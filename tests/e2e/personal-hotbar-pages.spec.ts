import { randomUUID } from "node:crypto";
import { expect, type Locator } from "@playwright/test";
import { openTable, test } from "./active-scene-fixture.js";
import { editHotbarSlot } from "./hotbar.js";
import { capture } from "./map-drawing.js";
import { expectCurrentCampaign, tableApi, temporaryCampaign } from "./table-seats.js";

const gm = { "x-user-id": "usr_demo_gm" };
const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });

test("a player can switch hotbar pages, review bag actions and draft without sending", async ({ page, request, activeTestScene }, info) => {
  test.setTimeout(90_000);
  const created = await request.post(tableApi + "/campaigns/camp_demo/systems/dnd-5e-srd/characters", {
    headers: mutation(), data: { templateId: "fighter", name: "Hotbar scout", ownerUserId: "usr_demo_player" },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const { actor } = await created.json();
  const actorUrl = tableApi + "/actors/" + actor.id;
  const revision = async () => (await (await request.get(actorUrl, { headers: gm })).json()).updatedAt;
  try {
    const placed = await request.post(tableApi + "/scenes/" + activeTestScene.id + "/tokens", {
      headers: mutation(), data: { name: "Scout token", actorId: actor.id, expectedUpdatedAt: activeTestScene.updatedAt,
        x: 350, y: 250, width: 50, height: 50, disposition: "friendly", hidden: false, locked: false },
    });
    expect(placed.ok(), await placed.text()).toBe(true);
    const piece = await placed.json();
    const map = await openTable(page, activeTestScene.name, true);
    // An icon-only reactions button still needs its full hit area in the header.
    const tableTools = page.getByRole("button", { name: "Table tools", exact: true });
    const inspector = page.locator(".topbar .inspector-toggle");
    await expect(tableTools).toBeVisible();
    await expect(inspector).toBeVisible();
    await expect.poll(async () => {
      const [button, toggle] = await Promise.all([tableTools.boundingBox(), inspector.boundingBox()]);
      return button && toggle ? toggle.x - button.x - button.width : -1;
    }, { message: "Keep table tools clear of the inspector toggle" }).toBeGreaterThanOrEqual(0);
    const bar = page.getByRole("group", { name: "Personal action hotbar" });
    const current = bar.getByRole("combobox", { name: "Hotbar page" });
    const edit = bar.getByRole("button", { name: "Edit hotbar" });
    const editor = page.getByRole("dialog", { name: "Edit hotbar" });
    const box = (name: string) => editor.getByRole("combobox", { name, exact: true });
    const pin = async (slot: number, type: "sheet" | "item" | "token" | "chat") => {
      await editHotbarSlot(page, slot);
      await box("Shortcut type").selectOption(type);
      if (type === "sheet" || type === "item") await box("Actor").selectOption(actor.id);
      if (type === "item") {
        const filter = editor.getByRole("searchbox", { name: "Filter shortcuts" });
        if (await filter.isVisible()) await filter.fill("Longsword");
        const weapon = box("Bag item").locator("option", { hasText: "Longsword" }).first();
        await box("Bag item").selectOption(await weapon.getAttribute("value") as string);
      }
      if (type === "token") await box("Token on this map").selectOption(piece.id);
      if (type === "chat") await box("Draft").selectOption("gm");
      await editor.getByRole("button", { name: "Pin to slot " + slot }).click();
      await expect(editor).toBeHidden();
    };
    const switchByKey = async (key: string, name: string) => {
      await edit.focus();
      await page.keyboard.press("Shift+" + key);
      await expect(current).toHaveValue(name);
    };
    const rolls: unknown[] = [];
    const posts: string[] = [];
    page.on("request", (event) => {
      if (event.method() !== "POST") return;
      if (event.url().endsWith("/actors/" + actor.id + "/roll")) {
        const input = event.postDataJSON();
        // Opening the sheet can refresh its selected action's read-only estimate.
        // Track every actual roll, preparation and prepared-action commit.
        if (input.commit !== false || input.prepare || input.preparedPreviewKey) rolls.push(input);
      }
      if (event.url().includes("/chat/messages")) posts.push(event.url());
    });
    // Nothing pinned yet, so the bar already offers what the character can do.
    await expect(bar.getByRole("group", { name: "Ready actions" }).getByRole("button", { name: /Longsword/ }).first()).toBeEnabled();
    await expect(current).toHaveCount(0);
    await pin(1, "token");
    await expect(current).toHaveValue("Play");
    await pin(2, "sheet");
    await bar.getByRole("button", { name: /Slot 1: Scout token/ }).click();
    const token = map.locator('button.token[data-token-id="' + piece.id + '"]');
    await expect(token).toBeFocused();
    await expect(token).toHaveAttribute("aria-pressed", "true");
    await bar.getByRole("button", { name: /Slot 2: Hotbar scout/ }).click();
    await expect(page.getByRole("region", { name: "Actor at a glance" })).toBeVisible();
    await switchByKey("2", "Combat");
    await pin(1, "item");
    const weapon = bar.getByRole("button", { name: /Slot 1: Longsword/ });
    await expect(weapon).toBeEnabled();
    await edit.focus();
    const beforeItem = await revision();
    await page.keyboard.press("1");
    const item = page.getByRole("dialog", { name: "Bag item" });
    const attack = item.getByRole("button", { name: /Longsword Attack/ });
    await expect(attack).toBeVisible();
    expect(rolls).toEqual([]);
    await capture(page, info, "bag-card");
    await attack.click();
    const target = page.getByRole("dialog", { name: "Target for Longsword Attack" });
    await target.getByRole("button", { name: "Roll without a target" }).click();
    const review = page.getByRole("group", { name: "Consequence review decision" });
    await review.getByRole("button", { name: /cancel/i }).click();
    expect(rolls).toEqual([expect.objectContaining({ prepare: true, commit: false, consumeResources: true })]);
    expect(await revision()).toBe(beforeItem);
    await switchByKey("3", "Social");
    await pin(1, "chat");
    const draft = bar.getByRole("button", { name: /Slot 1: Message GMs/ });
    await draft.click();
    const chat = page.getByRole("textbox", { name: "Chat message" });
    await expect(chat).toBeFocused();
    await expect(chat).toHaveValue("/gm ");
    await page.keyboard.type("Check the lantern");
    await page.keyboard.press("Shift+1");
    await expect(current).toHaveValue("Social");
    const message = await chat.inputValue();
    await draft.click();
    await expect(chat).toHaveValue(message);
    expect(posts).toEqual([]);
    const references = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("otte:hotbar:")).map((key) => localStorage[key]));
    expect(references.join(" ")).not.toMatch(/lantern|Hotbar scout|Longsword|Scout token/);
    await page.reload();
    await expect(current).toHaveValue("Social");
    await expect(page.locator('.session-pulse[data-connection-state="connected"]')).toBeVisible();
    await current.selectOption("Combat");
    await page.setViewportSize({ width: 375, height: 770 });
    const show = page.getByRole("button", { name: "Show scene", exact: true });
    if (await show.isVisible()) await show.click();
    const slots = bar.getByRole("button", { name: /^(Actions for|Show hotbar slots)/ });
    const tools = page.getByRole("group", { name: "Map tools", exact: true });
    await expect(slots).toBeInViewport({ ratio: 1 });
    await expect(current).toBeHidden();
    await expect(tools).toBeVisible();
    await capture(page, info, "hotbar-tools-phone");
    await slots.press("1");
    await expect(item).toBeHidden();
    await slots.click();
    await expect(tools).toBeHidden();
    await expect(current).toBeInViewport({ ratio: 1 });
    await expect(edit).toBeInViewport({ ratio: 1 });
    await expect(weapon).toBeInViewport({ ratio: 1 });
    await expect(weapon).toBeEnabled();
    await capture(page, info, "hotbar-phone");
    await weapon.click();
    await expect(attack).toBeInViewport();
    const changed = await request.patch(actorUrl, { headers: mutation(), data: { expectedUpdatedAt: await revision(), ownerUserId: "usr_demo_gm" } });
    expect(changed.ok(), await changed.text()).toBe(true);
    await expect(item).toBeHidden();
    await expect(bar.getByRole("button", { name: "Slot 1: Unavailable" })).toBeDisabled();
    await page.reload();
    if (await show.isVisible()) await show.click();
    await slots.click();
    await expect(current).toHaveValue("Combat");
    await expect(bar.getByRole("button", { name: "Slot 1: Unavailable" })).toBeDisabled();
    await expect(bar).not.toContainText("Longsword");
    await current.selectOption("Play");
    await expect(bar.getByRole("button", { name: "Slot 2: Unavailable" })).toBeDisabled();
    await expect(bar).not.toContainText("Hotbar scout");
    await bar.getByRole("button", { name: "Show map tools" }).click();
    await expect(tools).toBeVisible();
    await slots.press("Shift+2");
    await expect(current).toHaveValue("Combat");
    await edit.press("Escape");
    await expect(slots).toBeFocused();
    await expect(tools).toBeVisible();
  } finally {
    const removed = await request.delete(actorUrl, { headers: mutation(), params: { expectedUpdatedAt: await revision() } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
});

test("map tools and personal slots stay reachable as a signed-in GM rotates the table", async ({ page, activeTestScene }, info) => {
  test.setTimeout(90_000);
  // A second campaign adds the switcher row, which leaves the map its least height.
  const other = await temporaryCampaign(page, "Second table " + randomUUID().slice(0, 8), "dnd-5e-srd");
  const map = await openTable(page, activeTestScene.name);
  await page.evaluate(() => document.fonts.ready);
  const tools = page.getByRole("group", { name: "Map tools", exact: true });
  const bar = page.getByRole("group", { name: "Personal action hotbar" });
  const slots = bar.getByRole("button", { name: /^(Actions for|Show hotbar slots)/ });
  const back = bar.getByRole("button", { name: "Show map tools" });
  const show = page.getByRole("button", { name: "Show scene", exact: true });
  const inspect = page.getByRole("button", { name: "Show inspector", exact: true });
  // Same rotations as the production navigation test, with an authenticated live table.
  for (const [width, height] of [
    [320, 568], [360, 740], [390, 844], [640, 840], [641, 840], [768, 1024],
    [844, 390], [667, 375], [568, 320], [900, 640], [901, 640], [1024, 768], [1040, 760], [1041, 760], [1366, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    if (width === 320 || width === 844) await show.click();
    if (width === 360 || width === 900) await inspect.click();
    await expect(map).toBeVisible();
    await expect(tools).toBeVisible();
    const checkTargets = async (selector: string) => {
      await expect.poll(() => page.locator(selector).evaluateAll(elements => elements.flatMap(element => {
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        if (rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight &&
          element.contains(hit) && Math.min(rect.width, rect.height) >= (innerWidth <= 900 ? 44 : 30)) return [];
        return [element.getAttribute("aria-label"), rect.toJSON(), hit?.className];
      })), { message: "Hotbar and map targets at " + width }).toEqual([]);
    };
    if (width <= 900) {
      await expect(slots).toBeInViewport({ ratio: 1 });
      await checkTargets(".table-area > .toolbar .tool:visible, .hotbar-switch:visible");
      const dock = (await tools.boundingBox())!;
      if (width > height && height <= 520) {
        await checkTargets('.map-layer-dock[data-collapsed] button:visible');
        const scenes = page.getByRole("group", { name: "Scene navigation" });
        const current = scenes.locator("button.scene-tab.active");
        await expect(current).toBeInViewport({ ratio: 1 });
        await expect(current.locator(".scene-tab-thumb")).toBeInViewport({ ratio: 1 });
        await checkTargets(".scene-tabs button.scene-tab.active:visible");
        if (width === 844) {
          await expect(scenes.getByRole("button", { name: "Copy scene link" })).toBeInViewport({ ratio: 1 });
          expect((await current.boundingBox())!.x - (await scenes.boundingBox())!.x).toBeLessThan(3);
        }
        // The shortest phone view folds the camera row into Layers to clear the center of the map.
        const expandLayers = page.getByRole("button", { name: "Expand layer panel" });
        const collapseLayers = page.getByRole("button", { name: "Collapse layer panel" });
        const camera = page.getByRole("group", { name: "Battle map zoom controls" });
        const compact = width <= 640;
        if (compact) {
          await expect(camera).toBeHidden();
          await expandLayers.click();
          await checkTargets(".map-layer-dock .map-zoom-step:visible");
        }
        await expect(camera).toBeInViewport({ ratio: 1 });
        const layers = (await (compact ? collapseLayers : expandLayers).boundingBox())!;
        const zoom = (await camera.boundingBox())!;
        expect(Math.abs(layers.y + layers.height / 2 - zoom.y - zoom.height / 2), "One camera row at " + width).toBeLessThan(2);
        expect(Math.max(layers.y + layers.height, zoom.y + zoom.height), "Camera clears the hotbar at " + width).toBeLessThanOrEqual(dock.y);
        if (compact) {
          await collapseLayers.click();
          await expect(expandLayers).toBeInViewport({ ratio: 1 });
        }
      }
      if ([320, 641, 844].includes(width)) await capture(page, info, "hotbar-tools-" + width);
      if (width === 641 || width === 900) {
        const menu = tools.locator(".tool-more > summary");
        await menu.click();
        await expect(tools.getByRole("button", { name: "Measure circle" })).toBeInViewport({ ratio: 1 });
        await menu.press("Escape");
      }
      await slots.click();
      await expect(tools).toBeHidden();
      await expect(back).toBeVisible();
      expect(Math.abs((await bar.boundingBox())!.y - dock.y), "One shared row at " + width).toBeLessThan(3);
    } else {
      await expect(slots).toBeHidden();
    }
    await expect(bar.getByRole("button", { name: /^Open sheet for/ })).toBeVisible();
    await checkTargets(".personal-hotbar > :is(select, button):visible, .ready-actions > .ready-action:first-child > button");
    if ([320, 641, 844, 568, 901].includes(width)) await capture(page, info, "hotbar-live-" + width);
    if (width <= 900) await back.click();
  }
  await other.remove();
});

test("scene navigation keeps the active tab and keyboard focus visible through landscape rotation", async ({ page }) => {
  test.slow();
  const name = "Scene rotation " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  const initial = "Test table ccc8556b";
  const long = "The observatory at the far end of the Glass Causeway";
  try {
    // At 667px, 32 tabs capped at 158.640625px put the last button on a
    // half-pixel boundary. Competing snap targets used to clip its left edge.
    const rooms = Array.from({ length: 31 }, (_, index) => "Room " + (index + 1) + " on the west bank of the Glass Causeway");
    for (const label of [...rooms, long, initial]) {
      const current = await page.request.get(campaign.url);
      await expect(current).toBeOK();
      const created = await page.request.post(campaign.url + "/scenes", {
        headers: mutation(),
        data: { name: label, active: label === initial, width: 800, height: 600, gridSize: 50, expectedUpdatedAt: (await current.json()).updatedAt },
      });
      await expect(created).toBeOK();
    }
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await expect(page.locator("#workspace-inspector")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const strip = page.getByRole("group", { name: "Scene navigation" });
    const active = strip.locator("button.scene-tab.active");
    const neighbour = strip.getByRole("button", { name: long, exact: true });
    async function fullyVisible(tab: Locator) {
      // Let resize measurements and scroll snapping settle before checking both edges.
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await expect(tab).toBeInViewport({ ratio: 1 });
      await expect(tab.locator(".scene-tab-thumb")).toBeInViewport({ ratio: 1 });
    }
    await expect(active).toHaveText(initial);
    await expect.poll(() => strip.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
    await fullyVisible(active);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.getByRole("button", { name: "Show scene", exact: true }).click();
    await expect(page.locator("#workspace-inspector")).toBeHidden();
    await fullyVisible(active);
    await expect(strip.getByRole("button", { name: "Copy scene link" })).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 667, height: 375 });
    await fullyVisible(active);
    await expect(active).toHaveText(initial);

    // Focus can travel independently of the selected map until Enter.
    await active.press("ArrowLeft");
    await expect(neighbour).toBeFocused();
    await page.setViewportSize({ width: 844, height: 390 });
    await fullyVisible(neighbour);
    await expect(neighbour).toBeFocused();
    await expect(active).toHaveText(initial);
    await page.keyboard.press("Enter");
    await expect(active).toHaveText(long);
    await fullyVisible(active);
    await page.setViewportSize({ width: 667, height: 375 });
    await fullyVisible(active);
    await expect(active).toBeFocused();
  } finally {
    await campaign.remove();
  }
});
