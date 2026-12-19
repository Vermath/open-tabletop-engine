import { expect, test as base, type Page, type TestInfo } from "@playwright/test";
import type { Actor, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { expectCurrentCampaign, tableApi } from "./table-seats.js";

type OpenTextTable = (seat: "gm" | "player", viewport: { width: number; height: number }) => Promise<Page>;

// Other journeys can leave the demo on an empty map or change the fighter's rolls.
const test = base.extend<{ openTextTable: OpenTextTable }>({
  openTextTable: async ({ page: gm, browser }, use) => {
    const name = "West Gate " + crypto.randomUUID().slice(0, 8);
    const campaign = await temporaryChat(gm, name);
    const player = await browser.newPage();
    try {
      await campaign.invitePlayer(player);
      const ownerUserId = "usr_demo_player";
      const created = await gm.request.post(campaign.url + "/systems/dnd-5e-srd/characters", {
        headers: { "idempotency-key": crypto.randomUUID() },
        data: { templateId: "fighter", name: "Valen Ash", ownerUserId },
      });
      await expect(created).toBeOK();
      const { actor } = await created.json() as { actor: Actor };
      await expect(await gm.request.patch(tableApi + "/actors/" + actor.id, {
        headers: { "idempotency-key": crypto.randomUUID() },
        data: {
          expectedUpdatedAt: actor.updatedAt, data: { ...actor.data, conditions: ["blessed", "prone"] },
          manualOverrideReason: "Start the fighter prone with a blessing on saving throws",
        },
      })).toBeOK();
      const scenes = await gm.request.get(campaign.url + "/scenes");
      await expect(scenes).toBeOK();
      const scene = (await scenes.json() as Scene[]).find(row => row.active)!;
      await placeSceneToken(gm.request, scene.id, {
        name: actor.name, actorId: actor.id, ownerUserIds: [ownerUserId], x: 700, y: 550,
      });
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

async function expectWholeRollLabels(page: Page) {
  const buttons = page.locator(".ability-roll-actions button:not([data-roll-mode])");
  await expect(buttons.first()).toBeVisible();
  await expect(buttons.filter({ hasText: /Save.*1d4/ })).toHaveCount(6);
  // Label and modifier can stack on a phone, but neither should split in two.
  expect(await buttons.evaluateAll(rows => rows.flatMap(button => {
    if (button.scrollWidth > button.clientWidth + 1) return [button.getAttribute("aria-label")];
    const range = document.createRange();
    for (const label of [button.firstChild, button.querySelector("strong")?.firstChild]) {
      if (!label) continue;
      range.selectNodeContents(label);
      if (range.getClientRects().length > 1) return [button.getAttribute("aria-label")];
    }
    return [];
  }))).toEqual([]);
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
  const rail = page.locator(".workspace-mode-switcher button:visible, .rail-tools-toggle, .rail > .rail-utility");
  await expect(rail).toHaveCount(6);
  await expect.poll(() => rail.evaluateAll(controls => controls.flatMap(control => {
    const box = control.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return box.width < 44 || box.height < 44 || box.left < 0 || box.right > innerWidth || !hit || !control.contains(hit)
      || control.scrollWidth > control.clientWidth + 1 || control.scrollHeight > control.clientHeight + 1
      ? [control.getAttribute("aria-label") || control.textContent] : [];
  }))).toEqual([]);
  await expectReadablePhoneName(page);
  await capture(page, info, "phone-largest");
  await expectWholeRollLabels(page);
  const tokenPositions = await boardCoordinates(page);
  for (const width of [360, 390, 412]) {
    await page.setViewportSize({ width, height: 740 });
    await expectReadablePhoneName(page);
  }
  await page.setViewportSize({ width: 740, height: 320 });
  await expect(page.locator(".scene-board .token.primary-selected .token-nameplate")).toHaveCSS("translate", "none");
  await page.setViewportSize({ width: 320, height: 740 });
  await expectReadablePhoneName(page);
  expect(await boardCoordinates(page)).toEqual(tokenPositions);
  const tabs = page.getByRole("tablist", { name: "Inspector panels" });
  await tabs.getByRole("tab", { name: "Actors", exact: true }).press("End");
  await expect(tabs.getByRole("tab", { name: "Combat", exact: true })).toBeFocused();
  await expect.poll(() => tabs.evaluate(list => list.scrollWidth <= list.clientWidth + 1)).toBe(true);
  await page.getByRole("button", { name: "Account", exact: true }).press("Enter");
  await size.selectOption("system");
  await expectScale(page, 1);
  expect(profileWrites).toHaveLength(1);
});
