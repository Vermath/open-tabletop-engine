import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { FogPreset, Scene } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { button, capture, gm, openBoard, player } from "./map-drawing.js";
import { tableApi } from "./table-seats.js";

async function library(page: Page) {
  await page.locator('summary[aria-label="Advanced tools"]').press("Enter");
  await button(page, "Fog presets").click();
  const dialog = page.getByRole("dialog", { name: "Fog presets" });
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  return dialog;
}

test("a GM selects a named fog layout, handles a concurrent edit and undoes the whole replacement", async ({ page, browser, request, baseURL, activeTestScene: scene }, info) => {
  test.setTimeout(150_000);
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 940 } });
  const otherTab = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 940 });
  const campaign = tableApi + "/campaigns/camp_demo";
  const presets = campaign + "/fog-presets";
  const map = tableApi + "/scenes/" + scene.id;
  const read = async () => (await request.get(map, { headers: gm })).json() as Promise<Scene>;
  const saved = async () => ((await (await request.get(presets, { headers: gm })).json()) as FogPreset[])
    .filter((item) => item.sourceSceneId === scene.id);
  const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });
  const add = async (x: number, mode = "reveal") => {
    const response = await request.post(map + "/fog", { headers: mutation(),
      data: { x, y: 250, radius: mode === "reveal" ? 135 : 40, mode, expectedUpdatedAt: (await read()).updatedAt } });
    expect(response.ok(), await response.text()).toBe(true);
  };
  const firstName = scene.name + " gallery";
  const secondName = scene.name + " ambush";
  try {
    await add(280);
    const first = await request.post(presets, { headers: mutation(), data: {
      name: firstName, sceneId: scene.id, expectedSceneUpdatedAt: (await read()).updatedAt
    } });
    expect(first.ok(), await first.text()).toBe(true);
    await add(300, "hide");
    await Promise.all([openBoard(page, scene, "gm"), openBoard(otherTab, scene, "gm")]);
    const editor = await library(page);
    const observer = await library(otherTab);
    const choose = observer.getByLabel("Saved fog preset");
    await expect(choose).toHaveValue("");
    await expect(button(observer, "Apply preset")).toHaveCount(0);
    const name = editor.getByLabel("Fog preset name");
    await name.fill(secondName);
    await name.press("Enter");
    await expect(editor.getByRole("status")).toContainText(secondName);
    const second = (await saved()).find(({ name }) => name === secondName)!;
    await expect(choose.locator(`option[value="${second.id}"]`)).toHaveCount(1, { timeout: 15_000 });
    await choose.selectOption(second.id);
    await expect(observer.getByLabel("Fog preset mode")).toHaveValue("append");
    await expect(observer.locator("figcaption")).toContainText("2 hide");
    await editor.getByLabel("Fog preset mode").selectOption("replace");
    await expect(editor.locator("figcaption")).toContainText("1 hide");
    await capture(page, info, "fog-preset");

    await add(535);
    const old = await read();
    await expect(button(editor, "Review latest fog")).toBeVisible({ timeout: 15_000 });
    await expect(button(editor, "Apply preset")).toHaveCount(0);
    await button(editor, "Review latest fog").click();
    await button(editor, "Apply preset").click();
    await expect(editor).toBeHidden();
    await expect.poll(async () => (await read()).fog.map(({ mode }) => mode)).toEqual(["reveal", "hide"]);
    await button(page, "Undo scene edit").click();
    await expect.poll(async () => (await read()).fog).toEqual(old.fog);
    await library(page);
    await editor.getByLabel("Saved fog preset").selectOption(second.id);
    await button(editor, "Delete preset").click();
    await button(editor, "Cancel").click();
    expect(await saved()).toHaveLength(2);
    await button(editor, "Delete preset").click();
    await button(editor, "Confirm delete").click();
    await expect(editor.getByRole("status")).toContainText("Deleted");
    await expect(observer).toContainText("no longer available", { timeout: 15_000 });
    await button(observer, "Review latest fog").click();
    await expect(choose).toHaveValue("");
    await expect(button(observer, "Delete preset")).toHaveCount(0);
    expect((await saved()).map(({ name }) => name)).toEqual([firstName]);
    const firstSaved = (await saved())[0]!;
    await choose.selectOption(firstSaved.id);
    await otherTab.setViewportSize({ width: 375, height: 760 });
    await expect.poll(() => observer.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await capture(otherTab, info, "fog-preset-phone");
    await button(observer, "Apply preset").click();
    await expect(observer).toBeHidden();
    await expect.poll(async () => (await read()).fog.map(({ x }) => x)).toEqual([280, 300, 535, 280]);
    expect((await request.get(presets, { headers: player })).status()).toBe(403);
    expect(await (await request.get(campaign + "/snapshot", { headers: player })).text()).not.toContain(firstName);
  } finally {
    await context.close();
    for (const preset of await saved()) {
      await request.delete(presets + "/" + preset.id, { headers: mutation(), params: { expectedUpdatedAt: preset.updatedAt } });
    }
  }
});
