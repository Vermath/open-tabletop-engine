import { expectEmberTable, prepareTableSeat } from "./table-seats.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { observeInterfaceAudio } from "./interface-audio.js";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { User } from "../../packages/core/src/types.js";

// The built client permits same-origin requests through its web proxy.
const apiBaseUrl = process.env.OTTE_TEST_BUILT_WEB === "true" ? "" : `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}`;

async function openInspectorPanel(page: Page, panelName: string) {
  const showInspector = page.getByRole("button", { name: "Show inspector", exact: true });
  if (await showInspector.isVisible()) await showInspector.click();
  await selectInspectorPanel(page, panelName);
}

async function loginSeededDemo(page: Page, email = "gm@example.test", sync = false) {
  await page.goto("/");
  await page.evaluate(async ({ apiBaseUrl, email, sync }) => {
    const response = await fetch(`${apiBaseUrl}/api/v1/auth/login`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email })
    });
    if (!response.ok) throw new Error(await response.text());
    const login = (await response.json()) as { user: User };
    if (sync) localStorage.setItem("otte:play-preferences:1:" + JSON.stringify([login.user.id, login.user.createdAt]),
      JSON.stringify({ sync: true }));
    localStorage.setItem("otte:userId", login.user.id);
    localStorage.setItem("otte:sessionTransport", "cookie");
  }, { apiBaseUrl, email, sync });
  await page.goto("/");
  await expectEmberTable(page);
}

function isProfilePreferenceUpdate(response: { request(): { method(): string }; url(): string }) {
  return response.request().method() === "PATCH" && new URL(response.url()).pathname === "/api/v1/auth/profile";
}

async function ensure3dDiceEnabled(page: Page) {
  const textOnlyToggle = page.getByRole("button", { name: "Use text-only dice" });
  const enable3dToggle = page.getByRole("button", { name: "Enable 3D dice" });
  // The Chat tab can be selected before its dice tray has mounted.
  await expect(textOnlyToggle.or(enable3dToggle)).toBeVisible();
  if (await textOnlyToggle.isVisible()) return textOnlyToggle;
  await expect(enable3dToggle).toBeVisible();
  await enable3dToggle.click();
  await expect(textOnlyToggle).toHaveAttribute("aria-pressed", "true");
  return textOnlyToggle;
}

test("demo GM can turn 3D dice off for text-only rolling", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("otte:dice3d", "on");
  });
  await loginSeededDemo(page);
  await expect(page.getByLabel("Current campaign", { exact: true })).toBeVisible();

  await openInspectorPanel(page, "Chat");
  const textOnlyToggle = await ensure3dDiceEnabled(page);
  await expect(textOnlyToggle).toHaveAttribute("aria-pressed", "true");
  const updates: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PATCH" && request.url().endsWith("/api/v1/auth/profile")) updates.push(request.url());
  });
  await textOnlyToggle.click();

  const enable3dToggle = page.getByRole("button", { name: "Enable 3D dice" });
  await expect(enable3dToggle).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("otte:dice3d"))).toBe("off");

  await page.getByRole("textbox", { name: "Dice formula" }).fill("1d4");
  await page.getByRole("button", { name: "Roll dice" }).click();
  await expect(page.locator(".rail > .status")).toContainText(/Rolled \d+/);
  await expect(page.locator(".dice-cast-overlay")).toHaveCount(0);
  await page.reload();
  await expectEmberTable(page);
  await openInspectorPanel(page, "Chat");
  await expect(enable3dToggle).toHaveAttribute("aria-pressed", "false");
  expect(updates).toEqual([]);
});

test("3D dice preloads the physics stage when enabled", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("otte:dice3d", "on");
  });
  await loginSeededDemo(page);
  await expect(page.getByLabel("Current campaign", { exact: true })).toBeVisible();

  await openInspectorPanel(page, "Chat");
  await expect(await ensure3dDiceEnabled(page)).toHaveAttribute("aria-pressed", "true");
  const canvas = page.locator("#dice-box-stage canvas");
  await expect(canvas).toBeVisible({ timeout: 6_000 });
  // Signing out unmounts the tabletop. A warmed renderer must not keep drawing
  // into an old, detached surface when the player sits back down.
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await panel.locator(".manage-category-button", { hasText: "Account" }).click();
  await panel.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
  await expect(canvas).toHaveCount(0);
  await page.setViewportSize({ width: 1400, height: 866 });
  const explore = page.getByRole("button", { name: "Explore demo" });
  if (process.env.OTTE_TEST_BUILT_WEB === "true") {
    // Only a development build exposes the demo shortcut on the login screen.
    await expect(explore).toHaveCount(0);
    await loginSeededDemo(page);
  } else await explore.click();
  await expectEmberTable(page);
  await openInspectorPanel(page, "Chat");
  await ensure3dDiceEnabled(page);
  await expect(canvas).toBeVisible({ timeout: 6_000 });
  await expect.poll(() => canvas.evaluate((node) => {
    const element = node as HTMLCanvasElement;
    const parent = element.parentElement!;
    return element.width === parent.clientWidth && element.height === parent.clientHeight;
  })).toBe(true);
});

test("the layered dice cast reveals one result without progress or fallback toasts", async ({ page }) => {
  const physicsRequests: string[] = [];
  page.on("request", (request) => {
    const url = decodeURIComponent(request.url());
    if (/dice-runtime-|dice-box-threejs/.test(url)) physicsRequests.push(url);
  });
  // Start behind the API clock so we can pause at real time just before the new roll.
  await page.clock.install({ time: Date.now() - 60_000 });
  await page.addInitScript(() => {
    localStorage.setItem("otte:dice3d", "on");
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, contextId: string, ...args: unknown[]) {
      if (contextId.includes("webgl")) return null;
      return Reflect.apply(getContext, this, [contextId, ...args]);
    } as typeof getContext;
  });
  await loginSeededDemo(page);
  await expect(page.getByLabel("Current campaign", { exact: true })).toBeVisible();

  await openInspectorPanel(page, "Chat");
  await expect(await ensure3dDiceEnabled(page)).toHaveAttribute("aria-pressed", "true");

  await page.clock.pauseAt(new Date());
  const initialRollCards = await page.locator(".chat-roll-card").count();
  await page.getByRole("textbox", { name: "Dice formula" }).fill("1d4");
  await page.getByRole("button", { name: "Roll dice" }).click();

  const rollCard = page.locator(".chat-roll-card").nth(initialRollCards);
  await expect(rollCard).toBeVisible();
  await expect(rollCard.locator(".chat-roll-total")).toHaveText("...");
  await expect(rollCard.locator(".chat-roll-dice")).toHaveCount(0);
  await expect(page.locator(".rail > .status")).toContainText("Rolling dice");
  const diceToasts = page.locator(".toast").filter({ hasText: /Rolling dice|3D dice engine unavailable|Rolled/ });
  await expect(diceToasts).toHaveCount(0);

  // Run the queued overlay update without consuming any of the settle delay.
  await page.clock.runFor(0);
  await expect(page.locator(".dice-cast-die")).toHaveCount(1);
  const callout = page.locator(".dice-cast-label");
  const settleMs = await callout.evaluate((element) => parseFloat(getComputedStyle(element).getPropertyValue("--cast-label-delay")));
  expect(settleMs).toBeGreaterThan(0);
  expect(settleMs).toBeLessThanOrEqual(4_000);
  await page.clock.runFor(settleMs - 1);
  await expect(rollCard.locator(".chat-roll-total")).toHaveText("...");
  await page.clock.runFor(1);
  await expect(rollCard.locator(".chat-roll-total")).toHaveText(/^[1-4]$/);
  await expect(callout).toHaveCount(1);
  await expect(diceToasts).toHaveCount(0);
  await expect(rollCard.locator(".chat-roll-dice")).toHaveCount(0);
  await rollCard.locator(".chat-roll-summary").click();
  await expect(rollCard.locator(".chat-roll-dice")).toHaveCount(1);
  await expect(page.locator(".rail > .status")).toContainText(/Rolled [1-4]/);
  expect(physicsRequests).toEqual([]);
});

async function rollFromPage(page: Page, formula: string, visibility: "public" | "gm_only" | "whisper") {
  await page.evaluate(async ({ apiBaseUrl, formula, visibility }) => {
    const response = await fetch(`${apiBaseUrl}/api/v1/dice/roll`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
      body: JSON.stringify({ campaignId: "camp_demo", formula, visibility })
    });
    if (!response.ok) throw new Error(await response.text());
  }, { apiBaseUrl, formula, visibility });
}

test("leaving a campaign during a cast releases its concealed chat result", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("otte:dice3d", "on"));
  let unblockDiceAssets!: () => void;
  const diceAssetsPaused = new Promise<void>((resolve) => { unblockDiceAssets = resolve; });
  await page.route("**/assets/dice-box/**", async (route) => {
    await diceAssetsPaused;
    await route.continue();
  });
  try {
    await loginSeededDemo(page);
    const campaignName = "Dice switch " + Date.now().toString(36);
    await page.evaluate(async ({ apiBaseUrl, campaignName }) => {
      const response = await fetch(`${apiBaseUrl}/api/v1/campaigns`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({ name: campaignName })
      });
      if (!response.ok) throw new Error(await response.text());
    }, { apiBaseUrl, campaignName });
    await page.reload();
    await expectEmberTable(page);
    await openInspectorPanel(page, "Chat");
    await ensure3dDiceEnabled(page);
    await page.getByRole("textbox", { name: "Dice formula" }).fill("1d4+61");
    await page.getByRole("button", { name: "Roll dice" }).click();
    const rollTotal = page.locator(".chat-roll-card").filter({ hasText: "1d4+61" }).locator(".chat-roll-total");
    await expect(rollTotal).toHaveText("...");

    async function switchCampaign(name: string) {
      const switcher = page.locator("details.campaign-switcher");
      if (!(await switcher.evaluate((element) => (element as HTMLDetailsElement).open))) {
        await switcher.locator("summary").click();
      }
      await page.getByRole("navigation", { name: "Campaigns" }).getByRole("button", { name, exact: true }).click();
      await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText(name);
    }
    await switchCampaign(campaignName);
    await switchCampaign("The Ember Vault");
    await openInspectorPanel(page, "Chat");
    await expect(rollTotal).toHaveText(/6[2-5]/);
    await expect(page.locator(".dice-cast-label")).toHaveCount(0);
  } finally {
    unblockDiceAssets();
  }
});

test("the dice stage bounds callouts to the board and only displays rolls visible to its viewer", async ({ page, browser, baseURL }) => {
  test.slow();
  if (!baseURL) throw new Error("The dice test needs a web base URL.");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const playerContext = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  await playerContext.addInitScript(() => {
    Object.defineProperty(navigator, "connection", { value: { saveData: true } });
  });
  try {
    const player = await playerContext.newPage();
    await Promise.all([loginSeededDemo(page), loginSeededDemo(player, "player@example.test")]);
    await Promise.all([page, player].map(async (viewer) => {
      await expect(viewer.locator(".scene-viewport")).toBeVisible();
      await openInspectorPanel(viewer, "Chat");
      await ensure3dDiceEnabled(viewer);
    }));

    function callout(viewer: Page, formula: string) {
      return viewer.locator(".dice-cast-static .dice-cast-label").filter({ hasText: formula });
    }

    await rollFromPage(page, "1d6+31", "public");
    await expect(callout(page, "1d6+31")).toBeVisible();
    await expect(callout(player, "1d6+31")).toBeVisible();
    expect(await page.locator(".dice-table-stage").boundingBox()).toEqual(await page.locator(".scene-viewport").boundingBox());
    await expect(page.locator(".dice-table-stage canvas")).toHaveCount(0);
    await expect(player.locator(".dice-table-stage canvas")).toHaveCount(0);

    await rollFromPage(page, "1d6+32", "gm_only");
    await expect(callout(page, "1d6+32")).toBeVisible();
    await rollFromPage(page, "1d6+33", "whisper");
    await expect(callout(page, "1d6+33")).toBeVisible();
    await rollFromPage(page, "1d6+34", "public");
    await expect(callout(player, "1d6+34")).toBeVisible();
    await expect(player.locator(".dice-cast-label").filter({ hasText: /1d6\+3[23]/ })).toHaveCount(0);

    const stage = page.locator(".dice-table-stage");
    await page.getByRole("button", { name: "Manage", exact: true }).click();
    await expect.poll(() => stage.boundingBox()).toEqual(await page.locator(".workspace").boundingBox());
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    await expect(page.locator(".scene-viewport")).toBeVisible();
    await expect.poll(() => stage.boundingBox()).toEqual(await page.locator(".scene-viewport").boundingBox());
  } finally {
    await playerContext.close();
  }
});

// Keep the installed WebKit worker from bypassing the simulated profile failure.
const profileFailureTest = test.extend({ serviceWorkers: "block" });
profileFailureTest("mute works before profile persistence and text-only dice still play a cue", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    // With data saver active, this roll uses the original synthesized cue.
    Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
    const OriginalAudioContext = window.AudioContext;
    let contexts = 0;
    let notes = 0;
    Object.defineProperty(window, "interfaceAudioContexts", { get: () => contexts });
    Object.defineProperty(window, "interfaceAudioNotes", { get: () => notes });
    window.AudioContext = class extends OriginalAudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        contexts += 1;
      }
      override createOscillator() {
        notes += 1;
        return super.createOscillator();
      }
    };
  });
  await loginSeededDemo(page, "gm@example.test", true);
  await openInspectorPanel(page, "Chat");
  await ensure3dDiceEnabled(page);
  const mute = page.getByRole("button", { name: "Mute interface sounds", exact: true });
  const unmute = page.getByRole("button", { name: "Unmute interface sounds", exact: true });
  const countContexts = () => page.evaluate(() => Reflect.get(window, "interfaceAudioContexts") as number);
  if (await unmute.isVisible()) {
    const update = page.waitForResponse(isProfilePreferenceUpdate);
    await unmute.click();
    expect((await update).ok()).toBe(true);
  }
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/v1/auth/profile", async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    await pending;
    await route.fulfill({ status: 503, json: { error: "Preference storage unavailable" } });
  });
  try {
    const failed = page.waitForResponse(isProfilePreferenceUpdate);
    await mute.click();
    await expect(unmute).toBeVisible();
    await rollFromPage(page, "1d6+81", "public");
    await expect(page.locator(".dice-cast-label").filter({ hasText: "1d6+81" })).toBeVisible();
    expect(await countContexts()).toBe(0);
    release();
    expect((await failed).status()).toBe(503);
    await expect(unmute).toBeVisible();
    await rollFromPage(page, "1d6+82", "public");
    await expect(page.locator(".dice-cast-label").filter({ hasText: "1d6+82" })).toBeVisible();
    expect(await countContexts()).toBe(0);
  } finally {
    release();
    await page.unroute("**/api/v1/auth/profile");
  }

  const update = page.waitForResponse(isProfilePreferenceUpdate);
  await unmute.click();
  expect((await update).ok()).toBe(true);
  await expect(mute).toBeVisible();
  const switched = page.waitForResponse(isProfilePreferenceUpdate);
  await page.getByRole("button", { name: "Use text-only dice" }).click();
  expect((await switched).ok()).toBe(true);
  await rollFromPage(page, "1d6+83", "public");
  await expect.poll(countContexts).toBe(1);
  expect(await page.evaluate(() => Reflect.get(window, "interfaceAudioNotes"))).toBe(3);
  await expect(page.locator(".dice-cast-label").filter({ hasText: "1d6+83" })).toHaveCount(0);
});

test("the table decodes a single effects file after a gesture and falls back when files are paused", async ({ page }) => {
  const loads: string[] = [];
  page.on("request", request => {
    if (/table-effects[^/]*\.mp3/.test(request.url()) && request.resourceType() === "fetch") loads.push(request.url());
  });
  await page.addInitScript(() => {
    // Browser automation can activate a page before any keyboard or pointer input.
    const activation = { hasBeenActive: false };
    Object.defineProperty(navigator, "userActivation", { value: activation, configurable: true });
    window.addEventListener("pointerup", () => { activation.hasBeenActive = true; }, { once: true, capture: true });
  });
  const observed = await observeInterfaceAudio(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await prepareTableSeat(page, "gm");
  await page.goto("/");
  await expectEmberTable(page);
  expect(loads).toEqual([]);
  await page.getByRole("button", { name: "Live Table", exact: true }).click();
  const unmute = page.getByRole("button", { name: "Unmute interface sounds", exact: true });
  if (await unmute.isVisible()) await unmute.click();
  await expect.poll(observed).toMatchObject({ ready: true });
  expect(loads).toHaveLength(1);
  expect(new URL(loads[0]!).origin).toBe(new URL(page.url()).origin);
  const before = await observed();
  await rollFromPage(page, "1d6+86", "public");
  await expect.poll(observed).toMatchObject({ samples: before.samples + 1, notes: before.notes });
  await page.getByRole("button", { name: "Soundboard", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "Soundboard" });
  await panel.locator(".audio-device summary").click();
  await panel.getByLabel("Play audio files").uncheck();
  await rollFromPage(page, "1d6+87", "public");
  await expect.poll(observed).toMatchObject({ samples: before.samples + 1, notes: before.notes + 3 });
  expect(loads).toHaveLength(1);
});

test("a saved profile replaces an unsaved rail sound override", async ({ page }) => {
  await loginSeededDemo(page, "gm@example.test", true);
  const mute = page.getByRole("button", { name: "Mute interface sounds", exact: true });
  const unmute = page.getByRole("button", { name: "Unmute interface sounds", exact: true });
  await expect(mute.or(unmute)).toBeVisible();
  const originallyEnabled = await mute.isVisible();
  if (originallyEnabled) {
    const update = page.waitForResponse(isProfilePreferenceUpdate);
    await mute.click();
    expect((await update).ok()).toBe(true);
  }
  await expect(unmute).toBeVisible();
  await page.route("**/api/v1/auth/profile", async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    await route.fulfill({ status: 503, json: { error: "Preference storage unavailable" } });
  });
  try {
    const failed = page.waitForResponse(isProfilePreferenceUpdate);
    await unmute.click();
    expect((await failed).status()).toBe(503);
    await expect(mute).toBeVisible();
  } finally {
    await page.unroute("**/api/v1/auth/profile");
  }
  const notice = page.locator(".global-action-failure[role=alert]");
  await expect(notice).toContainText("Action failed");
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const manage = page.getByRole("region", { name: "Manage workspace panel" });
  await expect(manage).toBeVisible();
  // Desktop shortcuts move into Tools on a narrow display. Both the tray
  // and the original failure must remain reachable without changing the mute.
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 375, height: 450 });
  const tools = page.getByRole("button", { name: "Tools", exact: true });
  await expect(mute).toBeHidden();
  await tools.press("Enter");
  await mute.click({ trial: true });
  await mute.press("Escape");
  await expect(tools).toBeFocused();
  await expect(mute).toBeHidden();
  await expect(notice).toBeInViewport({ ratio: 1 });
  const retry = notice.getByRole("button", { name: "Retry" });
  await retry.click({ trial: true });
  await retry.press("Tab");
  await expect(notice.getByRole("button", { name: "Dismiss" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(notice).toHaveCount(0);
  await page.setViewportSize(desktop);
  await expect(mute).toBeVisible();
  await manage.locator(".manage-category-button", { hasText: "Account" }).click();
  await expect(manage.getByRole("checkbox", { name: "Play interface sounds" })).not.toBeChecked();
  const saved = page.waitForResponse(isProfilePreferenceUpdate);
  await manage.getByRole("button", { name: "Save profile & preferences" }).click();
  expect((await saved).ok()).toBe(true);
  await manage.getByRole("button", { name: "Close", exact: true }).click();
  await expect(unmute).toBeVisible();
  if (originallyEnabled) {
    const restored = page.waitForResponse(isProfilePreferenceUpdate);
    await unmute.click();
    expect((await restored).ok()).toBe(true);
  }
});

async function holdSoundPreferenceWrites(page: Page) {
  let releaseUnmute!: () => void;
  let releaseMute!: () => void;
  const pendingUnmute = new Promise<void>((resolve) => { releaseUnmute = resolve; });
  const pendingMute = new Promise<void>((resolve) => { releaseMute = resolve; });
  const patches: { enabled: boolean; volume: number; revision: string }[] = [];
  await page.route("**/api/v1/auth/profile", async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    const body = route.request().postDataJSON() as { expectedUpdatedAt: string; preferences: { interfaceSounds: { enabled: boolean; volume: number } } };
    const { enabled, volume } = body.preferences.interfaceSounds;
    patches.push({ enabled, volume, revision: body.expectedUpdatedAt });
    await (enabled ? pendingUnmute : pendingMute);
    await route.continue();
  });
  return {
    patches, releaseUnmute, releaseMute,
    async close() {
      releaseUnmute();
      releaseMute();
      await page.unroute("**/api/v1/auth/profile");
    },
  };
}

test("overlapping sound toggles keep the last choice and save it on the latest revision", async ({ page }) => {
  await loginSeededDemo(page, "gm@example.test", true);
  const mute = page.getByRole("button", { name: "Mute interface sounds", exact: true });
  const unmute = page.getByRole("button", { name: "Unmute interface sounds", exact: true });
  await expect(mute.or(unmute)).toBeVisible();
  const originallyEnabled = await mute.isVisible();
  if (originallyEnabled) {
    const update = page.waitForResponse(isProfilePreferenceUpdate);
    await mute.click();
    expect((await update).ok()).toBe(true);
  }
  await expect(unmute).toBeVisible();

  const { patches, releaseUnmute, releaseMute, close } = await holdSoundPreferenceWrites(page);
  try {
    const first = page.waitForResponse(isProfilePreferenceUpdate);
    await unmute.click();
    await expect.poll(() => patches.map(({ enabled }) => enabled)).toEqual([true]);
    await mute.click();
    await expect(unmute).toBeVisible();
    releaseUnmute();
    expect((await first).ok()).toBe(true);
    await expect.poll(() => patches.map(({ enabled }) => enabled)).toEqual([true, false]);
    expect(patches[1]!.revision).not.toBe(patches[0]!.revision);
    await expect(unmute).toBeVisible();
    const second = page.waitForResponse(isProfilePreferenceUpdate);
    releaseMute();
    expect((await second).ok()).toBe(true);
  } finally {
    await close();
  }

  await page.reload();
  await expect(unmute).toBeVisible();
  if (originallyEnabled) {
    const restore = page.waitForResponse(isProfilePreferenceUpdate);
    await unmute.click();
    expect((await restore).ok()).toBe(true);
  }
});

test("a profile save in flight preserves a newer rail mute", async ({ page }) => {
  await loginSeededDemo(page, "gm@example.test", true);
  const mute = page.getByRole("button", { name: "Mute interface sounds", exact: true });
  const unmute = page.getByRole("button", { name: "Unmute interface sounds", exact: true });
  await expect(mute.or(unmute)).toBeVisible();
  const profileUrl = apiBaseUrl + "/api/v1/auth/profile";
  const readProfile = async () => {
    const response = await page.request.get(profileUrl);
    expect(response.ok()).toBe(true);
    return (await response.json() as { user: User }).user;
  };
  const original = await readProfile();
  const originallyEnabled = await mute.isVisible();
  if (!originallyEnabled) {
    const update = page.waitForResponse(isProfilePreferenceUpdate);
    await unmute.click();
    expect((await update).ok()).toBe(true);
    await expect(mute).toBeVisible();
  }

  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const manage = page.getByRole("region", { name: "Manage workspace panel" });
  await manage.locator(".manage-category-button", { hasText: "Account" }).click();
  await expect(manage.getByRole("checkbox", { name: "Play interface sounds" })).toBeChecked();
  await manage.getByRole("slider", { name: "Interface sound volume" }).press("End");
  await expect(manage.getByRole("slider", { name: "Interface sound volume" })).toHaveValue("1");
  const { patches, releaseUnmute, releaseMute, close } = await holdSoundPreferenceWrites(page);
  try {
    const profile = page.waitForResponse(isProfilePreferenceUpdate);
    await manage.getByRole("button", { name: "Save profile & preferences" }).click();
    await expect.poll(() => patches.map(({ enabled }) => enabled)).toEqual([true]);
    await manage.getByRole("button", { name: "Close", exact: true }).click();
    await mute.click();
    await expect(unmute).toBeVisible();
    releaseUnmute();
    expect((await profile).ok()).toBe(true);
    await expect.poll(() => patches.map(({ enabled }) => enabled)).toEqual([true, false]);
    expect(patches[1]!.revision).not.toBe(patches[0]!.revision);
    expect(patches.map(({ volume }) => volume)).toEqual([1, 1]);
    await expect(unmute).toBeVisible();
    const latest = page.waitForResponse(isProfilePreferenceUpdate);
    releaseMute();
    expect((await latest).ok()).toBe(true);
  } finally {
    await close();
  }

  await page.reload();
  await expect(unmute).toBeVisible();
  const saved = await readProfile();
  expect(saved.preferences?.interfaceSounds).toEqual({ enabled: false, volume: 1 });
  const restore = await page.request.patch(profileUrl, {
    headers: { origin: new URL(page.url()).origin, "idempotency-key": crypto.randomUUID() },
    data: { expectedUpdatedAt: saved.updatedAt, displayName: saved.displayName, preferences: original.preferences },
  });
  expect(restore.ok(), await restore.text()).toBe(true);
});

test("a late HTTP receipt cannot leave an already settled realtime roll pending", async ({ page }) => {
  await loginSeededDemo(page);
  await openInspectorPanel(page, "Chat");
  await ensure3dDiceEnabled(page);
  await expect(page.getByRole("status", { name: /Session connection: Connected/ })).toBeVisible();
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/v1/dice/roll", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    await wait;
    await route.fulfill({ response });
  });
  const formula = "1d6+987";
  await page.getByRole("textbox", { name: "Dice formula" }).fill(formula);
  try {
    await page.getByRole("button", { name: "Roll dice" }).click();
    const card = page.locator(".chat-roll-card").filter({ hasText: formula }).last();
    await expect(card.locator(".chat-roll-total")).toHaveText(/^99[0-3]$|^98[89]$/);
  } finally { release(); }
  await expect(page.locator(".rail > .status")).toHaveText(/^Rolled (99[0-3]|98[89])$/);
});

test.describe("touch output on an iPad requesting desktop sites", () => {
  test.use({ hasTouch: true, viewport: { width: 879, height: 552 } });

  test("a roll and two footsteps reach the playing media stream and mute releases it", async ({ page }) => {
    test.slow();
    await page.addInitScript(() => {
      // Keep real Web Audio, MediaStream and HTMLMediaElement playback. Only
      // the identifying characteristics match an iPad in desktop mode.
      Object.defineProperty(navigator, "platform", { value: "MacIntel" });
      Object.defineProperty(navigator, "maxTouchPoints", { value: 5 });
      const meter = { started: 0, ticks: 0, peak: 0, closed: 0 };
      Reflect.set(window, "effectMeter", meter);
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.buffer?.length === 1 && this.context instanceof AudioContext) meter.ticks++;
        start.apply(this, args);
      };
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        const result = play.call(this);
        if (this.srcObject instanceof MediaStream) void result.then(() => { meter.started++; }, () => {});
        return result;
      };
      const destination = AudioContext.prototype.createMediaStreamDestination;
      AudioContext.prototype.createMediaStreamDestination = function () {
        const node = destination.call(this);
        const listener = this.createMediaStreamSource(node.stream);
        const analyser = this.createAnalyser();
        analyser.fftSize = 8192;
        listener.connect(analyser);
        const frames = new Float32Array(analyser.fftSize);
        const timer = setInterval(() => {
          if (!node.stream.active) { meter.closed++; clearInterval(timer); return; }
          analyser.getFloatTimeDomainData(frames);
          for (const sample of frames) meter.peak = Math.max(meter.peak, Math.abs(sample));
        }, 20);
        return node;
      };
    });
    const meter = () => page.evaluate(() => Reflect.get(window, "effectMeter") as Record<"started" | "ticks" | "peak" | "closed", number>);
    const observed = await observeInterfaceAudio(page);
    await prepareTableSeat(page, "gm");
    await page.goto("/");
    await expectEmberTable(page);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Live Table").tap();
    await button("Soundboard").tap();
    const panel = page.getByRole("complementary", { name: "Soundboard" });
    await expect(panel.getByRole("button", { name: "Test footsteps" })).toBeVisible();
    await expect.poll(observed).toMatchObject({ ready: true });
    await expect.poll(async () => (await meter()).started).toBeGreaterThan(0);
    expect((await meter()).ticks).toBeGreaterThan(0);
    const before = await observed();
    await button("Test footsteps").tap();
    await expect.poll(observed).toMatchObject({ samples: before.samples + 2 });
    await expect.poll(async () => (await meter()).peak).toBeGreaterThan(.001);
    await page.waitForTimeout(900);
    await page.evaluate(() => { Reflect.get(window, "effectMeter").peak = 0; });
    await rollFromPage(page, "1d6+84", "public");
    await expect.poll(observed).toMatchObject({ samples: before.samples + 3 });
    await expect.poll(async () => (await meter()).peak).toBeGreaterThan(.001);
    await panel.getByRole("button", { name: "Mute", exact: true }).tap();
    await expect.poll(async () => (await meter()).closed).toBeGreaterThan(0);
    await panel.getByRole("button", { name: "Unmute", exact: true }).tap();
    await button("Test dice").tap();
    await expect.poll(async () => {
      const next = await observed();
      return next.samples === before.samples + 4 || next.notes === before.notes + 3;
    }).toBe(true);
    await expect.poll(async () => (await meter()).started).toBeGreaterThan(1);
  });
});
