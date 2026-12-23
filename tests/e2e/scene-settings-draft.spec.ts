import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { MapAsset, Scene } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { blockNextDraftRemoval } from "./device-drafts.js";
import { button, gm } from "./map-drawing.js";
import { expectEmberTable, tableApi, tableRoute, tableSeat } from "./table-seats.js";

async function edit(page: Page) {
  const manage = button(page, "Manage");
  if (await manage.getAttribute("aria-pressed") !== "true") await manage.click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await panel.locator(".manage-category-button", { hasText: "Scenes" }).click();
  await expect(panel.getByRole("region", { name: "Scene gallery" })).toBeVisible();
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
    const discard = button(restored.getByRole("form", { name: "Edit scene " + nextName }), "Discard");
    await blockNextDraftRemoval(reopen, "scene-settings");
    await discard.click();
    await expect(restored.getByRole("alert")).toContainText("Couldn’t remove the draft");
    await expect(restored.getByLabel("Edit scene name")).toHaveValue("Abandoned revision");
    expect(await draftExists(reopen)).toBe(true);
    await discard.click();
    await expect(restored.getByLabel("Edit scene name")).toHaveValue(nextName);
    expect(await draftExists(reopen)).toBe(false);
    expect((await read()).name).toBe(nextName);
  } finally { await reopen.close(); }
});

test("a restored draft with an unavailable background keeps the current map until the GM chooses", async ({ page, request, activeTestScene: scene }) => {
  test.setTimeout(105_000);
  const url = tableApi + "/scenes/" + scene.id;
  const headers = () => ({ ...gm, "idempotency-key": randomUUID() });
  const read = async () => (await (await request.get(url, { headers: gm })).json()) as Scene;
  const created = new Set<MapAsset>();
  async function upload(current: boolean) {
    const id = randomUUID();
    const result = await request.post(tableApi + "/campaigns/" + scene.campaignId + "/assets/upload", {
      params: current ? { sceneId: scene.id, setAsBackground: true, expectedSceneUpdatedAt: scene.updatedAt } : {},
      headers: { ...headers(), "content-type": "image/svg+xml", "x-asset-name": id + ".svg" },
      data: `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect id="map-${id}" width="800" height="600" fill="#${id.slice(0, 6)}"/></svg>`,
    });
    expect(result.ok(), await result.text()).toBe(true);
    const { asset, deduplicated } = await result.json() as { asset: MapAsset; deduplicated?: boolean };
    expect(deduplicated).not.toBe(true);
    created.add(asset);
    return asset;
  }
  async function remove(asset: MapAsset) {
    const result = await request.patch(tableApi + "/assets/" + asset.id + "/lifecycle", {
      headers: headers(), data: { status: "deleted", expectedUpdatedAt: asset.updatedAt },
    });
    expect(result.ok(), await result.text()).toBe(true);
    created.delete(asset);
  }
  try {
    const current = await upload(true);
    const replacement = await upload(false);
    await tableSeat(page, "gm");
    await page.locator(".scene-tab").filter({ hasText: scene.name }).click();
    await edit(page);
    const form = page.getByRole("form", { name: "Edit scene " + scene.name, exact: true });
    const background = form.getByLabel("Edit scene background asset");
    const save = button(form, "Save");
    await expect(background).toHaveValue(current.id);
    await background.selectOption(replacement.id);
    await form.getByLabel("Edit scene folder").fill("Gatehouse");
    await expect(form.getByText("Draft saved on this device.")).toBeVisible();
    const before = await read();
    await remove(replacement);
    await page.reload();
    await expectEmberTable(page);
    await edit(page);
    await expect(form.getByText("Draft restored from this device.")).toBeVisible();
    await expect(background).toHaveValue(replacement.id);
    await expect(background.locator("option:checked")).toHaveText("Unavailable background");
    await expect(form.getByRole("alert")).toContainText("Choose another background");
    await expect(save).toBeDisabled();
    await form.getByLabel("Edit scene folder").press("Enter");
    expect(await read()).toMatchObject({ updatedAt: before.updatedAt, backgroundAssetId: current.id });
    await background.selectOption({ label: "No background" });
    await expect(save).toBeEnabled();
    const matches = tableRoute(url);
    const response = page.waitForResponse((r) => matches(r.url()) && r.request().method() === "PATCH");
    await save.click();
    const updated = await response;
    expect(updated.ok(), await updated.text()).toBe(true);
    expect(updated.request().postDataJSON()).toMatchObject({ backgroundAssetId: null, folder: "Gatehouse" });
    expect((await read()).backgroundAssetId).toBeUndefined();
  } finally {
    for (const asset of created) await remove(asset);
  }
});

test("restored scene setup stays private until submitted and never restores activation", async ({ page, request, activeTestScene: scene }) => {
  test.setTimeout(105_000);
  await page.setViewportSize({ width: 1500, height: 940 });
  await tableSeat(page, "gm");
  const title = scene.name + " cellar";
  const campaign = tableApi + "/campaigns/camp_demo";
  const created: Scene[] = [];
  const draft = () => page.evaluate(() => Object.entries(localStorage).find(([key]) => key.includes("otte:draft:scene-create:v1:"))?.[1]);
  async function form() {
    const manager = await edit(page);
    const drawer = manager.locator("details.create-drawer", { hasText: "New scene" });
    if (!await drawer.evaluate((el) => (el as HTMLDetailsElement).open)) await drawer.locator(":scope > summary").click();
    return { manager, setup: drawer.locator("form.create-drawer-form") };
  }
  async function submit(name: string) {
    const response = page.waitForResponse((reply) => reply.request().method() === "POST" && reply.url().endsWith("/campaigns/camp_demo/scenes"));
    await button(page, name).click();
    const result = await response;
    expect(result.ok(), await result.text()).toBe(true);
    const added = await result.json() as Scene;
    created.push(added);
    return added;
  }
  try {
    const { setup } = await form();
    await setup.getByLabel("Scene name").fill(title);
    await setup.getByLabel("Scene folder").fill("Secret floor");
    await setup.getByLabel("Scene width").fill("1750");
    await setup.getByLabel("Scene grid type").selectOption("hex-pointy");
    await setup.getByLabel("Scene player visibility").selectOption("dynamic");
    await setup.getByLabel("Activate for players").check();
    expect(await draft()).toContain(title);
    expect(await draft()).not.toContain('"active"');
    expect(await (await request.get(campaign + "/scenes", { headers: gm })).text()).not.toContain(title);
    await page.reload();
    await expectEmberTable(page);
    const restored = await form();
    await expect(restored.setup.getByText("Draft restored from this device.")).toBeVisible();
    await expect(restored.setup.getByLabel("Scene name")).toHaveValue(title);
    await expect(restored.setup.getByLabel("Activate for players")).not.toBeChecked();
    // Failed removal must not opt this recovered draft into quick creation.
    await blockNextDraftRemoval(page, "scene-create");
    await button(restored.setup, "Discard new scene draft").click();
    await expect(restored.setup.getByRole("alert")).toContainText("Couldn’t remove the draft");
    await expect(restored.setup.getByLabel("Scene name")).toHaveValue(title);
    await button(restored.manager, "Close").click();
    await button(page, "Prep").click();
    const quick = await submit("Add draft scene after newest scene");
    expect(quick).toMatchObject({ active: false, gridType: "square", width: 1200, folder: "prep" });
    expect(quick.name).not.toBe(title);
    expect(await draft()).toContain(title);
    await expect(page.locator(".scene-tab.active")).toContainText(quick.name);
    await form();
    const shared = await submit("Add Scene");
    expect(shared).toMatchObject({ name: title, folder: "Secret floor", active: false, gridType: "hex-pointy", width: 1750, visibilityMode: "dynamic" });
    await expect.poll(draft).toBeUndefined();
    await setup.getByLabel("Scene name").fill("Another floor");
    await button(setup, "Discard new scene draft").click();
    await expect(setup.getByLabel("Scene name")).toHaveValue("");
    expect(await draft()).toBeUndefined();
    const editForm = page.getByRole("form", { name: "Edit scene " + title, exact: true });
    const activate = editForm.getByLabel("Activate for players on save");
    await editForm.getByLabel("Edit scene folder").fill("Secret staircase");
    await activate.check();
    await expect(activate).toBeChecked();
    await expect(activate).toHaveAccessibleDescription("Saving will switch the player map to this scene.");
    await page.reload();
    await expectEmberTable(page);
    const manager = await edit(page);
    const tab = manager.locator(".scene-card").filter({ hasText: title });
    if (await tab.getAttribute("aria-pressed") !== "true") await tab.click();
    await expect(editForm.getByLabel("Edit scene folder")).toHaveValue("Secret staircase");
    await expect(activate).not.toBeChecked();
    await expect(activate).toHaveAccessibleDescription("Selected scene is prep-only until activated.");
    await button(editForm, "Discard").click();
    expect(await (await request.get(tableApi + "/scenes/" + shared.id, { headers: gm })).json()).toMatchObject({ active: false, folder: "Secret floor" });
  } finally {
    for (const added of created.reverse()) {
      const url = tableApi + "/scenes/" + added.id;
      const current = await request.get(url, { headers: gm });
      if (current.ok()) await request.delete(url, { headers: { ...gm, "idempotency-key": randomUUID() },
        params: { expectedUpdatedAt: (await current.json()).updatedAt } });
    }
  }
});
