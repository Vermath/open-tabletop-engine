import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { Scene, Token } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { board, button, capture, gm, openBoard, player } from "./map-drawing.js";
import { tableApi } from "./table-seats.js";

const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });
const panel = (page: Page) => page.getByRole("region", { name: "Annotation layers and history" });
const templates = (page: Page) => board(page).locator(".annotation-layer:not(.draft) .scene-annotation.template");

test("keyboard template review spares chosen figures and keeps a hidden target out of player hints and save rolls", async ({ page, browser, baseURL, request, activeTestScene: scene }, info) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1450, height: 940 });
  const url = tableApi + "/scenes/" + scene.id;
  const read = async (headers = gm) => (await (await request.get(url, { headers })).json()) as Scene;
  const readToken = async (id: string) => {
    const result = await request.get(url + "/tokens", { headers: gm });
    expect(result.ok(), await result.text()).toBe(true);
    return (await result.json() as Token[]).find((token) => token.id === id)!;
  };
  async function place(name: string, x: number, hidden = false) {
    const result = await request.post(url + "/tokens", { headers: mutation(),
      data: { name, x, y: 300, width: 50, height: 50, hidden, expectedUpdatedAt: (await read()).updatedAt } });
    expect(result.ok(), await result.text()).toBe(true);
    return result.json() as Promise<Token>;
  }
  const guard = await place("East guard", 350);
  const hidden = await place("Veiled ranger", 450, true);
  const spared = await place("Innkeeper", 400);
  const listener = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  const guest = await listener.newPage();
  const rolls: { visibility: string; label: string }[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/dice/roll")) rolls.push(r.postDataJSON());
  });
  try {
    await Promise.all([openBoard(page, scene, "gm"), openBoard(guest, scene, "player")]);
    await expect(button(guest, "Area template")).toHaveCount(0);
    await expect(board(guest).locator('[data-token-id="' + hidden.id + '"]')).toHaveCount(0);
    await button(page, "Area template").click();
    const tools = panel(page);
    await button(tools, "Burst").click();
    await expect(tools.getByLabel("Template damage formula")).toHaveValue("3d6");
    await tools.getByLabel("Template damage formula").fill("2");
    await capture(page, info, "template-preset");
    await button(tools, "Close annotation settings").click();
    const map = board(page);
    const rings = map.locator(".keyboard-preview [data-template-token]");
    await map.press("Enter");
    await expect(rings).toHaveCount(3);
    await expect(map.locator(".keyboard-preview .template-readout")).toHaveText("Circle 15 ft · 3 in area");
    await expect(templates(guest)).toHaveCount(0);
    await map.press("Escape");
    await expect(rings).toHaveCount(0);
    await expect(templates(page)).toHaveCount(0);
    await map.press("Enter");
    await capture(page, info, "template-aim");
    await map.press("Enter");
    await expect(templates(page)).toHaveCount(1);
    await expect(templates(guest)).toHaveCount(1);
    await expect(board(guest).locator("[data-template-token]")).toHaveCount(0);
    const saved = (await read()).annotations[0]!;
    expect(saved).toMatchObject({ templateShape: "circle", radius: 150, templateSaveDc: 14, templateDamageFormula: "2", templateDamageType: "fire" });
    expect(saved.affectedTokenIds).toHaveLength(3);
    const publicScene = await read(player);
    expect(publicScene.annotations[0]?.effectHint).toContain("2 affected tokens");
    expect(JSON.stringify(publicScene)).not.toContain(hidden.id);
    await button(page, "Area template").click();
    const review = tools.getByRole("region", { name: "Area template automation" });
    await review.getByRole("checkbox", { name: "Innkeeper" }).uncheck();
    await expect(review).toContainText("2 of 3 selected");
    await capture(page, info, "template-review");
    // The third roll only starts resolution. Both targets must be written and
    // the refreshed table must arrive before the GM can safely resolve again.
    const [guardUpdate, hiddenUpdate] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith("/tokens/" + guard.id)),
      page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith("/tokens/" + hidden.id)),
      button(review, "Resolve saves").click()
    ]);
    expect(guardUpdate.ok()).toBe(true);
    expect(hiddenUpdate.ok()).toBe(true);
    expect(rolls).toHaveLength(3);
    expect(rolls.map(({ label }) => label).sort()).toEqual(["Circle template save damage", "East guard Dexterity save", "Veiled ranger Dexterity save"]);
    expect(rolls.filter((roll) => roll.label.endsWith(" save")).map((roll) => roll.visibility)).toEqual(["gm_only", "gm_only"]);
    await expect(button(review, "Resolve saves")).toBeEnabled({ timeout: 15_000 });
    await expect(guest.getByText(/Veiled ranger/)).toHaveCount(0);
    expect((await readToken(spared.id)).conditions ?? []).toHaveLength(0);
    const current = await readToken(guard.id);
    expect(current.conditions?.some(({ name }) => name.includes("Dexterity"))).toBe(true);
    const moved = await request.patch(tableApi + "/tokens/" + guard.id, { headers: mutation(),
      data: { x: 50, y: 50, expectedUpdatedAt: current.updatedAt } });
    expect(moved.ok(), await moved.text()).toBe(true);
    await expect(button(review, "Refresh targets")).toBeVisible();
    await expect(button(review, "Apply damage")).toBeDisabled();
    await button(review, "Refresh targets").click();
    await expect(review.getByRole("checkbox", { name: "East guard" })).toHaveCount(0);
    await expect(review).toContainText("2 of 2 selected");
    expect((await read(player)).annotations[0]?.affectedTokenIds).toEqual([spared.id]);
  } finally { await listener.close(); }
});

test("phone GM can set a cone length, aim with the keyboard and undo without leaving Blank Canvas", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await button(page, "Try Blank Canvas").click();
  await expect(button(page, "Prep")).toHaveAttribute("aria-pressed", "true");
  const show = button(page, "Show scene");
  if (await show.isVisible()) await show.click();
  const writes: string[] = [];
  page.on("request", (event) => {
    if (event.method() !== "GET" && event.url().includes("/api/v1/scenes/")) writes.push(event.url());
  });
  await page.locator('summary[aria-label="Advanced tools"]').click();
  await button(page, "Area template").click();
  const tools = panel(page);
  await button(tools, "Frost").click();
  await expect(tools.getByLabel("Template distance")).toHaveValue("15");
  await expect.poll(() => tools.evaluate((el) => el.clientHeight >= 350 && el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await capture(page, info, "template-phone");
  await button(tools, "Close annotation settings").click();
  const map = board(page);
  await map.press("Enter");
  await map.press("ArrowRight");
  await expect(map.locator(".keyboard-preview .template-readout")).toContainText("Cone 15 ft");
  await map.press("Enter");
  await expect(templates(page)).toHaveClass(/cone-template/);
  await page.setViewportSize({ width: 1450, height: 940 });
  await button(page, "Select").click();
  const endpoint = button(map, "Edit end Template annotation in Session prep");
  const readout = map.locator(".template-readout");
  await endpoint.press("ArrowRight");
  await expect(readout).toContainText("Cone 20 ft");
  await endpoint.press("Escape");
  await expect(readout).toHaveText("Cone 15 ft");
  await endpoint.press("ArrowRight");
  await endpoint.press("Enter");
  await expect(readout).toHaveText("Cone 20 ft");
  await button(page, "Undo scene edit").click();
  await expect(readout).toHaveText("Cone 15 ft");
  expect(writes).toEqual([]);
});
