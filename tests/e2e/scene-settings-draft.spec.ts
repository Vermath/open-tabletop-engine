import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { button, gm } from "./map-drawing.js";
import { expectEmberTable, tableApi, tableSeat } from "./table-seats.js";

async function edit(page: Page) {
  const manage = button(page, "Manage");
  if (await manage.getAttribute("aria-pressed") !== "true") await manage.click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await panel.locator(".manage-category-button", { hasText: "Scenes" }).click();
  await expect(panel.getByText("Scene Manager", { exact: true })).toBeVisible();
  return panel;
}

test("unsent scene changes survive closing the tab, require review over newer settings and clear after save or discard", async ({ page, request, activeTestScene: scene }) => {
  test.setTimeout(105_000);
  const url = tableApi + "/scenes/" + scene.id;
  const read = async () => (await (await request.get(url, { headers: gm })).json()) as Scene;
  const draftExists = (current: Page) => current.evaluate((id) => Object.keys(localStorage)
    .some((key) => key.includes("otte:draft:scene-settings:v1:") && key.includes(id)), scene.id);
  await tableSeat(page, "gm");
  await page.locator(".scene-tab").filter({ hasText: scene.name }).click();
  const original = await edit(page);
  const nextName = scene.name + " at midnight";
  await original.getByLabel("Edit scene name").fill(nextName);
  await expect(original.getByText("Draft saved on this device.")).toBeVisible();
  expect(await draftExists(page)).toBe(true);
  expect((await read()).name).toBe(scene.name);
  const reopen = await page.context().newPage();
  const address = page.url();
  await page.close();
  try {
    const remote = await request.patch(url, { headers: { ...gm, "idempotency-key": randomUUID() },
      data: { folder: "Upstairs", expectedUpdatedAt: (await read()).updatedAt } });
    expect(remote.ok(), await remote.text()).toBe(true);
    await reopen.goto(address);
    await expectEmberTable(reopen);
    const restored = await edit(reopen);
    await expect(restored.getByLabel("Edit scene name")).toHaveValue(nextName);
    await expect(restored.getByLabel("Edit scene folder")).toHaveValue("Upstairs");
    await expect(restored.getByText("Draft restored from this device.")).toBeVisible();
    const form = restored.getByRole("form", { name: "Edit scene " + scene.name });
    await expect(button(form, "Save")).toBeDisabled();
    await button(form, "Keep my edits on the latest scene").click();
    const updated = reopen.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith("/scenes/" + scene.id));
    await button(form, "Save").click();
    const result = await updated;
    expect(result.ok(), await result.text()).toBe(true);
    expect(result.request().postDataJSON().expectedUpdatedAt).toBe((await remote.json()).updatedAt);
    expect(await read()).toMatchObject({ folder: "Upstairs", name: nextName });
    await expect.poll(() => draftExists(reopen)).toBe(false);
    await restored.getByLabel("Edit scene name").fill("Abandoned revision");
    await button(restored.getByRole("form", { name: "Edit scene " + nextName }), "Discard").click();
    await expect(restored.getByLabel("Edit scene name")).toHaveValue(nextName);
    expect(await draftExists(reopen)).toBe(false);
    expect((await read()).name).toBe(nextName);
  } finally { await reopen.close(); }
});
