import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Scene, Token } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { board, button, capture, gm, openBoard, player } from "./map-drawing.js";
import { tableApi } from "./table-seats.js";

const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });

test("a GM traces sight through glass, records a private pair ruling, then spares blocked template targets", async ({ page, browser, baseURL, request, activeTestScene: scene }, info) => {
  test.setTimeout(180_000);
  const desktop = { width: 1450, height: 940 };
  await page.setViewportSize(desktop);
  const url = tableApi + "/scenes/" + scene.id;
  const read = async (headers = gm) => {
    const result = await request.get(url, { headers });
    expect(result.ok(), await result.text()).toBe(true);
    return result.json() as Promise<Scene>;
  };
  const wall = await request.patch(url, { headers: mutation(), data: { expectedUpdatedAt: scene.updatedAt,
    walls: [{ id: "glass", kind: "window", x1: 450, y1: 150, x2: 450, y2: 450, open: false, blocksVision: false, blocksMovement: true }],
  } });
  expect(wall.ok(), await wall.text()).toBe(true);
  async function place(name: string, x: number, y: number, hidden = false) {
    const result = await request.post(url + "/tokens", { headers: mutation(),
      data: { name, x, y, width: 50, height: 50, hidden, expectedUpdatedAt: (await read()).updatedAt } });
    expect(result.ok(), await result.text()).toBe(true);
    return result.json() as Promise<Token>;
  }
  const archer = await place("Archer", 300, 300);
  const guard = await place("East guard", 500, 300);
  const hidden = await place("Veiled ranger", 500, 250, true);
  const initial = await read();
  const listener = await browser.newContext({ baseURL, viewport: desktop });
  const guest = await listener.newPage();
  try {
    await Promise.all([openBoard(page, scene, "gm"), openBoard(guest, scene, "player")]);
    for (const seat of [page, guest]) {
      const expand = button(seat, "Expand layer panel");
      if (await expand.isVisible()) await expand.click();
      await seat.locator(".tactical-map-aids > summary").click();
    }
    await expect(board(guest).locator('[data-token-id="' + hidden.id + '"]')).toHaveCount(0);
    await expect(button(guest, "Line of fire")).toHaveCount(0);
    const launch = button(page, "Line of fire");
    const dialog = page.getByRole("dialog", { name: "Line of fire" });
    await launch.click();
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    const source = dialog.getByRole("combobox", { name: "Trace source" });
    const target = dialog.getByRole("combobox", { name: "Trace target" });
    await source.selectOption(archer.id);
    await target.selectOption(guard.id);
    const summary = dialog.getByRole("status");
    await expect(summary).toContainText("20 ft to center");
    await expect(summary).toContainText("0 of 5 physical paths clear");
    await expect(summary).toContainText("5 of 5 sight lines clear");
    await expect(dialog.locator('[data-ray="blocked"]')).toHaveCount(5);
    await button(dialog, "Swap direction").click();
    await expect(source).toHaveValue(guard.id);
    await button(dialog, "Swap direction").click();
    await target.selectOption(hidden.id);
    await capture(page, info, "fire-window");
    await button(dialog, "Sight").click();
    await expect(dialog.locator('[data-ray="clear"]')).toHaveCount(5);
    await button(dialog, "Full map").click();
    await expect(dialog.locator('[data-map-view="map"]')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await capture(page, info, "fire-sight-phone");
    await page.setViewportSize(desktop);
    await button(dialog, "Use pair for ruling").click();
    const ruling = page.getByRole("region", { name: "Manual cover rulings" });
    const level = ruling.getByRole("combobox", { name: "Cover", exact: true });
    await expect(level).toBeFocused();
    expect((await read()).updatedAt).toBe(initial.updatedAt);
    await level.selectOption("total");
    const note = "Panes withstand ordinary arrows";
    await ruling.getByRole("textbox", { name: "Note" }).fill(note);
    const [saved] = await Promise.all([
      page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/cover-overrides")),
      button(ruling, "Save ruling").click()
    ]);
    expect(saved.ok(), await saved.text()).toBe(true);
    expect((await read()).coverOverrides).toMatchObject([{ sourceTokenId: archer.id, targetTokenId: hidden.id, level: "total", note }]);
    await launch.click();
    await expect(dialog).toContainText("GM ruling · Total cover");
    await page.keyboard.press("Escape");
    await expect(launch).toBeFocused();
    await button(page, "Collapse layer panel").click();

    await button(page, "Area template").click();
    const tools = page.getByRole("region", { name: "Annotation layers and history" });
    await button(tools, "Burst").click();
    await button(tools, "Close annotation settings").click();
    await board(page).press("Enter");
    await board(page).press("Enter");
    await expect(board(page).locator(".annotation-layer:not(.draft) .scene-annotation.template")).toHaveCount(1);
    const before = await read();
    expect(before.annotations[0]?.affectedTokenIds).toHaveLength(3);
    await button(page, "Area template").click();
    const review = tools.getByRole("region", { name: "Area template automation" });
    await review.getByRole("checkbox", { name: /Veiled ranger/ }).uncheck();
    await button(review, "Check cover").click();
    await target.selectOption(guard.id);
    await expect(dialog).toContainText("0 of 5 physical paths clear");
    await capture(page, info, "fire-burst");
    await button(dialog, "Spare blocked (1)").click();
    await expect(review).toContainText("1 of 3 selected");
    await expect(review.getByRole("checkbox", { name: "Archer" })).toBeChecked();
    await expect(review.getByRole("checkbox", { name: /Veiled ranger/ })).not.toBeChecked();
    await review.getByRole("checkbox", { name: "East guard" }).check();
    await expect(review).toContainText("2 of 3 selected");
    expect((await read()).updatedAt).toBe(before.updatedAt);
    const projected = await read(player);
    expect(projected.annotations[0]?.affectedTokenIds).toHaveLength(2);
    expect(JSON.stringify(projected)).not.toContain(hidden.id);
    expect(JSON.stringify(projected)).not.toContain(note);
    await expect(guest.locator(".tactical-map-aids")).not.toContainText(note);
    await expect(button(guest, "Check cover")).toHaveCount(0);
  } finally {
    await listener.close();
  }
});
