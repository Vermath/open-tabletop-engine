import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { openTable, test } from "./active-scene-fixture.js";
import { tableApi } from "./table-seats.js";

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
    const bar = page.getByRole("group", { name: "Personal action hotbar" });
    const current = bar.getByRole("combobox", { name: "Hotbar page" });
    const edit = bar.getByRole("button", { name: "Edit hotbar" });
    const editor = page.getByRole("dialog", { name: "Edit hotbar" });
    const box = (name: string) => editor.getByRole("combobox", { name, exact: true });
    const pin = async (slot: number, type: "sheet" | "item" | "token" | "chat") => {
      await bar.getByRole("button", { name: "Slot " + slot + ": Assign" }).click();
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
      if (event.url().endsWith("/actors/" + actor.id + "/roll")) rolls.push(event.postDataJSON());
      if (event.url().includes("/chat/messages")) posts.push(event.url());
    });
    await expect(current).toHaveValue("Play");
    await pin(1, "token");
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
    await page.keyboard.press("1");
    const item = page.getByRole("dialog", { name: "Bag item" });
    const attack = item.getByRole("button", { name: /Longsword Attack/ });
    await expect(attack).toBeVisible();
    expect(rolls).toEqual([]);
    if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("bag-card.png"), animations: "disabled" });
    await attack.click();
    const target = page.getByRole("dialog", { name: "Target for Longsword Attack" });
    await target.getByRole("button", { name: "Use action" }).click();
    const review = page.getByRole("group", { name: "Consequence review decision" });
    await review.getByRole("button", { name: /cancel/i }).click();
    expect(rolls).toEqual([expect.objectContaining({ prepare: true, consumeResources: true })]);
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
    await expect(current).toBeInViewport();
    await expect(edit).toBeInViewport();
    await expect(weapon).toBeInViewport();
    await expect(weapon).toBeEnabled();
    if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("hotbar-phone.png"), animations: "disabled" });
    await weapon.click();
    await expect(attack).toBeInViewport();
    const changed = await request.patch(actorUrl, { headers: mutation(), data: { expectedUpdatedAt: await revision(), ownerUserId: "usr_demo_gm" } });
    expect(changed.ok(), await changed.text()).toBe(true);
    await expect(item).toBeHidden();
    await expect(bar.getByRole("button", { name: "Slot 1: Unavailable" })).toBeDisabled();
    await page.reload();
    if (await show.isVisible()) await show.click();
    await expect(current).toHaveValue("Combat");
    await expect(bar.getByRole("button", { name: "Slot 1: Unavailable" })).toBeDisabled();
    await expect(bar).not.toContainText("Longsword");
    await current.selectOption("Play");
    await expect(bar.getByRole("button", { name: "Slot 2: Unavailable" })).toBeDisabled();
    await expect(bar).not.toContainText("Hotbar scout");
  } finally {
    const removed = await request.delete(actorUrl, { headers: mutation(), params: { expectedUpdatedAt: await revision() } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
});
