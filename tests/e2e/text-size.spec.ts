import { expect, test as base, type Page, type TestInfo } from "@playwright/test";
import { temporaryChat } from "./chat-fixture.js";
import { createBlessedFighter, expectWholeRollLabels } from "./blessed-fighter.js";
import { expectCurrentCampaign } from "./table-seats.js";

type OpenTextTable = (seat: "gm" | "player", viewport: { width: number; height: number }) => Promise<Page>;

// Other journeys can leave the demo on an empty map or change the fighter's rolls.
const test = base.extend<{ openTextTable: OpenTextTable }>({
  openTextTable: async ({ page: gm, browser }, use) => {
    const name = "West Gate " + crypto.randomUUID().slice(0, 8);
    const campaign = await temporaryChat(gm, name);
    const player = await browser.newPage();
    try {
      await campaign.invitePlayer(player);
      await createBlessedFighter(gm, campaign.url);
      await use(async (seat, viewport) => {
        const page = seat === "gm" ? gm : player;
        await page.setViewportSize(viewport);
        await page.goto(campaign.live);
        await expectCurrentCampaign(page, name);
        return page;
      });
    } finally {
      await player.close();
      await campaign.remove();
    }
  },
});

const textSize = (page: Page) => page.getByRole("combobox", { name: "Text size", exact: true });
const closeAccount = (page: Page) => page.getByRole("region", { name: "Manage workspace panel" })
  .getByRole("button", { name: "Close", exact: true }).press("Enter");

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

async function expectScale(page: Page, multiplier: number) {
  const { body, root } = await page.evaluate(() => ({
    body: parseFloat(getComputedStyle(document.body).fontSize),
    root: parseFloat(getComputedStyle(document.documentElement).fontSize),
  }));
  // Engines quantize fractional CSS pixels. Firefox reports 18.1875 for
  // 14px at 130%. Compare within a single layout unit at either root size.
  expect(Math.abs(body - root * 14 / 16 * multiplier)).toBeLessThanOrEqual(1 / 60);
}

async function boardCoordinates(page: Page) {
  const tokens = page.locator(".scene-board button[data-token-id]");
  await expect(tokens.first()).toBeVisible();
  return tokens.evaluateAll(nodes => nodes.map(element => {
    const { left, top, width, height } = (element as HTMLElement).style;
    return [element.getAttribute("data-token-id"), left, top, width, height];
  }));
}

async function expectReadablePhoneName(page: Page) {
  const label = page.locator(".scene-board .token.primary-selected .token-nameplate");
  await expect(label).toBeVisible();
  await expect(label).toBeInViewport({ ratio: 1 });
  await expect.poll(() => label.evaluate(element => {
    const name = element.getBoundingClientRect();
    const obstacles = document.querySelectorAll(".map-layer-dock, .scene-canvas-tools, .scene-board .token.primary-selected, " +
      ".scene-board .token.primary-selected :is(.token-conditions, .token-hp, .token-resize-corner)");
    return Array.from(obstacles).every(control => {
      const box = control.getBoundingClientRect();
      return box.right <= name.left || box.left >= name.right || box.bottom <= name.top || box.top >= name.bottom;
    });
  })).toBe(true);
}

test("the mobile action switch fits both captions and leaves room for the map tools at largest text", async ({ openTextTable }) => {
  test.slow();
  for (const seat of ["gm", "player"] as const) {
    const page = await openTextTable(seat, { width: 390, height: 844 });
    await page.keyboard.press("Control+k");
    const search = page.getByRole("combobox", { name: "Command palette search" });
    await search.fill("font size");
    await search.press("Enter");
    await textSize(page).selectOption("largest");
    await closeAccount(page);
    const toggle = page.locator(".personal-hotbar .hotbar-switch");
    for (const [actions, map] of [["Actions", "Map"], ["Acciones", "Mapa"]] as const) {
      if (actions === "Acciones") {
        await page.evaluate(() => localStorage.setItem("otte.locale", "es"));
        await page.reload();
      }
      await expect(page.locator("html")).toHaveAttribute("data-text-size", "largest");
      await expect(toggle).toHaveText(actions);
      await page.evaluate(() => document.fonts.ready);
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        for (const caption of [actions, map]) {
          await expect(toggle).toHaveText(caption);
          await expect.poll(() => toggle.evaluate(button => {
            const box = button.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(button.lastChild!);
            const text = range.getBoundingClientRect();
            const tools = button.closest(".table-area")!.querySelector(".toolbar")!;
            return box.width >= 44 && box.height >= 44 && text.width > 0 && range.getClientRects().length === 1
              && text.left >= box.left - 1 && text.right <= box.right + 1 && text.bottom <= box.bottom + 1
              && (button.getAttribute("aria-expanded") === "true" || (tools.getBoundingClientRect().left >= box.right
                && tools.scrollWidth <= tools.clientWidth + 1));
          }), { message: seat + " " + caption + " at " + width }).toBe(true);
          await toggle.click();
        }
      }
    }
  }
});

test("both edges of the zoom percentage reset the map at largest text", async ({ openTextTable }) => {
  const page = await openTextTable("gm", { width: 1440, height: 900 });
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "Command palette search" });
  await search.fill("font size");
  await search.press("Enter");
  await textSize(page).selectOption("largest");
  await closeAccount(page);
  await expectScale(page, 1.3);
  const reset = page.getByRole("button", { name: /^Reset battle map zoom from / });
  const value = reset.locator(".map-zoom-value");
  for (const edge of ["right", "left"] as const) {
    await page.getByRole("button", { name: "Zoom battle map in", exact: true }).click();
    await expect(value).toHaveText("125%");
    // Measure the text itself, which can extend past the button into a zoom step.
    const point = await value.evaluate(async (label, edge) => {
      await document.fonts.ready;
      const range = document.createRange();
      range.selectNodeContents(label);
      const box = range.getBoundingClientRect();
      const x = edge === "right" ? box.right - 1 : box.left + 1;
      const y = box.top + box.height / 2;
      return { x, y, onReset: label.closest("button")!.contains(document.elementFromPoint(x, y)) };
    }, edge);
    expect(point.onReset, edge + " edge of 125%").toBe(true);
    await page.mouse.click(point.x, point.y);
    await expect(value).toHaveText("100%");
  }
});

test("the selected map tool is visible in More and in forced colors", async ({ openTextTable }) => {
  const page = await openTextTable("gm", { width: 320, height: 844 });
  const more = page.locator(".toolbar .tool-more > summary");
  const ping = page.locator(".tool-more-panel").getByRole("button", { name: "Ping", exact: true });
  await more.press("Enter");
  await expect(ping).toHaveAttribute("aria-pressed", "false");
  const idle = await ping.evaluate(button => getComputedStyle(button).backgroundColor);
  await ping.press("Enter");
  await more.press("Enter");
  await expect(ping).toHaveAttribute("aria-pressed", "true");
  await expect(ping).not.toHaveCSS("background-color", idle);
  await page.emulateMedia({ forcedColors: "active" });
  await expect(ping).toHaveCSS("border-block-end-width", "3px");
});

test("actor tabs and ability scores stay readable at every table text size", async ({ openTextTable }) => {
  test.slow();
  const page = await openTextTable("gm", { width: 390, height: 844 });
  for (const size of ["system", "compact", "larger", "largest"]) {
    if (size !== "system") {
      await page.keyboard.press("Control+k");
      const palette = page.getByRole("combobox", { name: "Command palette search" });
      await palette.fill("font size");
      await palette.press("Enter");
      await textSize(page).selectOption(size);
      await closeAccount(page);
    }
    for (const width of [320, 343, 345, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const scores = page.locator(".actor-core-statistics .ability-score");
      await expect(scores).toHaveCount(6);
      const tabs = page.getByRole("tablist", { name: "Actor sheet views" }).getByRole("tab");
      await expect(tabs).toHaveCount(4);
      await expect.poll(() => tabs.evaluateAll(elements => elements.flatMap(tab => {
        const range = document.createRange();
        range.selectNodeContents(tab);
        const lines = new Set(Array.from(range.getClientRects(), box => Math.round(box.top)));
        return lines.size === 1 && tab.scrollWidth <= tab.clientWidth + 1 ? [] : [tab.textContent];
      })), { message: "Actor tabs at " + width + " with " + size + " text" }).toEqual([]);
      await expect.poll(() => scores.evaluateAll(elements => elements.flatMap(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const box = element.getBoundingClientRect();
        const text = range.getBoundingClientRect();
        const controls = element.closest(".ability-row")?.querySelector(".ability-roll-actions")?.getBoundingClientRect();
        const overlaps = !controls || (text.right > controls.left && text.left < controls.right &&
          text.top < controls.bottom && text.bottom > controls.top);
        return !text.width || range.getClientRects().length !== 1 || text.left < box.left - 1 || text.right > box.right + 1 || overlaps
          ? [element.textContent] : [];
      })), { message: size + " at " + width }).toEqual([]);
    }
  }
});

test("a GM can resize text by keyboard without changing the browser default or board coordinates", async ({ openTextTable }, info) => {
  test.setTimeout(75_000);
  const page = await openTextTable("gm", { width: 1366, height: 810 });
  const original = await boardCoordinates(page);
  const zoom = await page.locator(".map-zoom-value").textContent();
  const rootSize = await page.locator("html").evaluate(root => getComputedStyle(root).fontSize);
  await capture(page, info, "live-system");
  const prep = page.getByRole("button", { name: "Prep", exact: true });
  await prep.press("Enter");
  await expect(page.locator(".workspace-prep")).toBeVisible();
  await capture(page, info, "prep-system");

  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "Command palette search" });
  await search.fill("font size");
  await search.press("Enter");
  const size = textSize(page);
  await expect(size).toBeFocused();
  await expect(size).toHaveValue("system");
  await expectScale(page, 1);
  await capture(page, info, "manage-system");
  await size.press("Home");
  await expect(size).toHaveValue("compact");
  await expectScale(page, 0.9);
  await size.press("End");
  await expect(size).toBeFocused();
  await expect(size).toHaveValue("largest");
  await expectScale(page, 1.3);
  await expect(page.locator("html")).toHaveCSS("font-size", rootSize);
  const campaign = page.getByRole("navigation", { name: "Manage sections" }).getByText("Campaign", { exact: true });
  await expect(campaign).toBeVisible();
  expect(await campaign.evaluate(title => {
    const range = document.createRange();
    range.selectNodeContents(title);
    return range.getClientRects().length;
  })).toBe(1);
  await capture(page, info, "manage-largest");
  // Respect a larger browser text baseline as well as the in-table choice.
  const browserSize = await page.addStyleTag({ content: "html { font-size: 20px }" });
  await expectScale(page, 1.3);
  await browserSize.evaluate(style => { style.parentNode?.removeChild(style); });
  await closeAccount(page);
  expect(await boardCoordinates(page)).toEqual(original);
  await expect(page.locator(".map-zoom-value")).toHaveText(zoom!);
  await expectWholeRollLabels(page);
  await capture(page, info, "live-largest");
  await prep.press("Enter");
  await expect(page.locator(".workspace-prep")).toBeVisible();
  await expectScale(page, 1.3);
  await capture(page, info, "prep-largest");
});

test("a player keeps larger type local with sync enabled and can reach the controls at 320px", async ({ openTextTable }, info) => {
  test.setTimeout(75_000);
  const page = await openTextTable("player", { width: 320, height: 740 });
  await expectReadablePhoneName(page);
  await capture(page, info, "phone-system");
  const profileWrites: string[] = [];
  page.on("request", request => {
    if (request.method() === "PATCH" && request.url().endsWith("/api/v1/auth/profile")) profileWrites.push(request.postData()!);
  });
  await page.getByRole("button", { name: "Account", exact: true }).press("Enter");
  const size = textSize(page);
  await expect(size).toHaveAccessibleDescription(/Stays in this browser/);
  await size.press("ArrowDown");
  await expect(size).toHaveValue("larger");
  await expectScale(page, 1.15);
  expect(profileWrites).toEqual([]);
  const form = page.locator(".profile-preferences");
  const sync = form.getByRole("checkbox", { name: "Sync play preferences across devices" });
  await sync.check();
  await form.getByRole("button", { name: "Save profile & preferences" }).click();
  await expect(form.getByRole("status")).toHaveText("Profile preferences synced");
  await size.press("End");
  await expect(size).toHaveValue("largest");
  await page.reload();
  await expect(size).toHaveValue("largest", { timeout: 20_000 });
  await expect(sync).toBeChecked();
  expect(profileWrites).toHaveLength(1);
  expect(profileWrites[0]).not.toMatch(/text[-_]?size|larger|largest/i);
  await expectScale(page, 1.3);
  await size.focus();
  await expect(size).toBeInViewport({ ratio: 1 });
  expect(await page.locator(".text-size-preference").evaluate(area => area.scrollWidth <= area.clientWidth)).toBe(true);
  await capture(page, info, "phone-account-largest");
  await closeAccount(page);
  // The active sheet's full-screen control lives beside its tab. All six
  // destinations must remain reachable with the largest text at 320px.
  const sheet = page.getByRole("button", { name: "Sheet · full screen", exact: true });
  await expect(sheet).toHaveCount(1);
  const controls = page.locator(".workspace-mode-switcher button:visible, .rail-tools-toggle, .rail > .rail-utility").or(sheet);
  await expect(controls).toHaveCount(6);
  await expect.poll(() => controls.evaluateAll(buttons => buttons.flatMap(control => {
    const box = control.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return box.width < 44 || box.height < 44 || box.left < 0 || box.right > innerWidth || !hit || !control.contains(hit)
      || control.scrollWidth > control.clientWidth + 1 || control.scrollHeight > control.clientHeight + 1
      ? [control.getAttribute("aria-label") || control.textContent] : [];
  }))).toEqual([]);
  await expectReadablePhoneName(page);
  await capture(page, info, "phone-largest");
  await expectWholeRollLabels(page);
  await sheet.press("Enter");
  const split = page.getByRole("button", { name: "Split view with Sheet", exact: true });
  await expect(split).toBeInViewport({ ratio: 1 });
  await expectWholeRollLabels(page);
  await split.press("Enter");
  await expect(sheet).toBeInViewport({ ratio: 1 });
  const tokenPositions = await boardCoordinates(page);
  for (const width of [360, 390, 412]) {
    await page.setViewportSize({ width, height: 740 });
    await expectReadablePhoneName(page);
  }
  await page.setViewportSize({ width: 740, height: 320 });
  const showScene = page.getByRole("button", { name: "Show scene", exact: true });
  if (await showScene.isVisible()) await showScene.click();
  await expectReadablePhoneName(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.locator(".scene-board .token.primary-selected .token-nameplate")).toHaveCSS("translate", "none");
  await page.setViewportSize({ width: 320, height: 740 });
  await expectReadablePhoneName(page);
  expect(await boardCoordinates(page)).toEqual(tokenPositions);
  const showInspector = page.getByRole("button", { name: "Show inspector", exact: true });
  if (await showInspector.isVisible()) await showInspector.click();
  const tabs = page.getByRole("tablist", { name: "Inspector panels" });
  await tabs.getByRole("tab", { name: "Actors", exact: true }).press("End");
  await expect(tabs.getByRole("tab", { name: "Combat", exact: true })).toBeFocused();
  await expect.poll(() => tabs.evaluate(list => list.scrollWidth <= list.clientWidth + 1)).toBe(true);
  await page.getByRole("button", { name: "Account", exact: true }).press("Enter");
  await size.selectOption("system");
  await expectScale(page, 1);
  expect(profileWrites).toHaveLength(1);
});
