import { randomUUID } from "node:crypto";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { remountInspectorPanel, selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi, tableRoute, tableSeat } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const headers = () => ({ "idempotency-key": "sheet-" + randomUUID() });
const inspectorSheet = (page: Page) => page.locator("#workspace-inspector").getByRole("region", { name: "Custom character sheet" });
function post(page: Page, endpoint: string) {
  const matches = tableRoute(endpoint);
  return page.waitForResponse(response => response.request().method() === "POST" && matches(response.url()));
}

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE !== "true") return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

async function studio(page: Page) {
  await page.setViewportSize({ width: 1366, height: 850 });
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await selectInspectorPanel(page, "Plugins");
  await page.getByRole("button", { name: "Sheet builder", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Sheet builder", exact: true });
  // The first launch fetches the editor separately from the Plugins panel.
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  return {
    dialog,
    button: (name: string) => dialog.getByRole("button", { name, exact: true }),
    tab: (name: string) => dialog.getByRole("navigation", { name: "Sheet design" }).getByRole("button", { name, exact: true }),
    field: (name: string) => dialog.getByRole("textbox", { name, exact: true }),
    number: (name: string) => dialog.getByRole("spinbutton", { name, exact: true }),
    select: (name: string) => dialog.getByRole("combobox", { name, exact: true }),
  };
}

async function cleanup(page: Page, original: string, systemId: string, actorId: string) {
  if (actorId) {
    const url = tableApi + "/actors/" + actorId;
    const actor = await (await page.request.get(url)).json();
    const removed = await page.request.delete(url, { headers: headers(), params: { expectedUpdatedAt: actor.updatedAt } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
  const current = await (await page.request.get(campaign)).json();
  if (current.defaultSystemId !== systemId) return;
  const restored = await page.request.post(campaign + "/systems/" + encodeURIComponent(original) + "/install", {
    headers: headers(), data: { expectedUpdatedAt: current.updatedAt },
  });
  expect(restored.ok(), await restored.text()).toBe(true);
}

// Registration is immutable, so use a fresh ID on the project's disposable API fixture.
test("a GM designs, tests and publishes a sheet, then a player edits and rolls with a real resource cost", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(140_000);
  const peer = await browser.newContext({ baseURL, viewport: { width: 1366, height: 850 }, extraHTTPHeaders: { Origin: baseURL! } });
  const player = await peer.newPage();
  const id = randomUUID().slice(0, 8);
  const title = "Kite Couriers " + id;
  const systemId = "kite-couriers-" + id;
  const actor = "Tess " + id;
  const action = "Race the gale " + id;
  let actorId = "";
  let original = "";
  try {
    await tableSeat(player, "player");
    const { dialog, field, tab, button, number, select } = await studio(page);
    original = (await (await page.request.get(campaign)).json()).defaultSystemId;
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && /\/(?:systems\/[^?]+|actors|dice\/roll)$/.test(request.url())) writes.push(request.url());
    });
    await capture(page, info, "builder-start");
    await dialog.getByRole("button", { name: /Cloudbreak Crew/ }).click();
    await field("System name").fill(title);
    await expect(field("System ID")).toHaveValue(systemId);
    await tab("Fields").click();
    await button("Spark").click();
    await number("Maximum").fill("4");
    await button("Add field").click();
    await field("Field label").fill("Steady");
    await select("Field type").selectOption("boolean");
    await dialog.getByRole("checkbox", { name: "Checked at creation" }).check();
    await expect(dialog.getByRole("checkbox", { name: "Sample Steady" })).toBeChecked();
    await button("Undo design change").click();
    await expect(dialog.getByRole("checkbox", { name: "Sample Steady" })).not.toBeChecked();
    await button("Redo design change").click();
    await capture(page, info, "builder-fields");
    await tab("Rolls").click();
    await field("Roll label").fill(action);
    await number("Fixed bonus").fill("1");
    await dialog.getByRole("checkbox", { name: "Wit", exact: true }).check();
    await number("Cost per roll").fill("2");
    await expect(button("Try " + action)).toContainText("2d6+4");
    await button("Try " + action).click();
    await expect(number("Sample Spark")).toHaveValue("1");
    await expect(button("Try " + action)).toBeDisabled();
    await capture(page, info, "builder-rolls");
    await button("Reset sample").click();
    await expect(number("Sample Spark")).toHaveValue("3");

    const download = page.waitForEvent("download");
    await button("Download draft").click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(systemId + "-1.0.0.sheet.json");
    await tab("System").click();
    await field("System name").fill("Unsaved changes");
    const input = dialog.locator('input[type="file"]');
    await input.setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from('{"entrypoints":{"server":"unsupported"}}') });
    await expect(dialog.getByRole("alert")).toContainText("Sheet builder");
    await expect(field("System name")).toHaveValue("Unsaved changes");
    await input.setInputFiles(await file.path());
    await button("Replace draft").click();
    await expect(field("System name")).toHaveValue(title);
    await tab("Setup").click();
    await expect(button("Register version")).toBeEnabled();
    expect(writes).toEqual([]);
    await capture(page, info, "builder-review");

    const registration = post(page, tableApi + "/systems/install");
    await button("Register version").click();
    const registered = await registration;
    expect(registered.ok(), (await registered.text()).slice(0, 300)).toBe(true);
    expect(registered.request().postDataJSON().manifest).toMatchObject({
      id: systemId, version: "1.0.0", entrypoints: {}, definition: { kind: "declarative-v1", actorDefaults: { spark: 3 } },
    });
    await expect(button("Bind rules version")).toBeEnabled();
    await expect(button("Activate")).toBeDisabled();
    await expect(button("Create character")).toBeDisabled();
    const binding = post(page, campaign + "/systems/" + systemId + "/binding");
    await button("Bind rules version").click();
    const bound = await binding;
    expect(bound.ok(), (await bound.text()).slice(0, 300)).toBe(true);
    const identity = (await bound.json()).binding;
    expect(identity).toMatchObject({ systemId, version: "1.0.0" });
    expect((await (await page.request.get(campaign)).json()).defaultSystemId).toBe(original);
    await button("Activate").click();
    await expect(dialog.getByText(/This version is the campaign default/)).toBeVisible();
    await field(title + " character name").fill(actor);
    await select("Sheet owner").selectOption("usr_demo_player");
    await capture(page, info, "builder-create");
    const creating = post(page, campaign + "/actors");
    await button("Create character").click();
    const created = await creating;
    expect(created.ok(), (await created.text()).slice(0, 300)).toBe(true);
    actorId = (await created.json()).id;
    expect(created.request().postDataJSON()).toMatchObject({ name: actor, systemId, ownerUserId: "usr_demo_player", expectedUpdatedAt: expect.any(String) });
    await expect(dialog).toBeHidden();
    await expect(inspectorSheet(page)).toBeVisible();
    const party = player.getByRole("region", { name: "Party", exact: true });
    await party.getByRole("button", { name: new RegExp(actor) }).click();
    const sheet = inspectorSheet(player);
    const spark = sheet.getByRole("spinbutton", { name: "Spark" });
    await expect(spark).toHaveValue("3");
    await expect(spark).toHaveAttribute("max", "4");
    await expect(sheet.getByRole("checkbox", { name: "Steady" })).toBeChecked();
    await sheet.getByRole("spinbutton", { name: "Nerve" }).fill("3");
    await sheet.getByRole("button", { name: "Save fields" }).click();
    const roll = sheet.getByRole("button", { name: "Roll " + action, exact: true });
    await expect(roll).toBeEnabled();
    await expect(sheet).toContainText("2d6+5");
    const rolling = post(player, campaign + "/systems/" + systemId + "/actors/" + actorId + "/roll");
    await roll.click();
    const response = await rolling;
    expect(response.ok(), (await response.text()).slice(0, 300)).toBe(true);
    expect(response.request().postDataJSON()).toMatchObject({ expectedSystem: identity, expectedActorUpdatedAt: expect.any(String) });
    expect(await response.json()).toMatchObject({ actor: { data: { spark: 1 } }, cost: { before: 3, after: 1, amount: 2 } });
    await expect(spark).toHaveValue("1");
    await expect(roll).toBeDisabled();
    await expect(sheet).toContainText("Costs 2 Spark · 1 remaining");
    await expect(sheet).not.toContainText("→ -1");
    await expect(inspectorSheet(page).getByRole("spinbutton", { name: "Spark" })).toHaveValue("1");
    await capture(player, info, "builder-live-player");
  } finally {
    await peer.close();
    if (original) await cleanup(page, original, systemId, actorId);
  }
});

test("a sheet draft survives panel changes without keeping sample rolls or files", async ({ page }) => {
  test.setTimeout(90_000);
  const { dialog, button, field, tab, number } = await studio(page);
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && /\/(?:systems\/[^?]+|actors|dice\/roll)$/.test(request.url())) writes.push(request.url());
  });
  const copies = () => page.evaluate(() => Object.keys(localStorage)
    .filter((key) => key.includes("otte:draft:sheet-builder:")).map((key) => localStorage.getItem(key)));
  const reopen = async () => {
    await button("Close sheet builder").click();
    await expect(dialog).toBeHidden();
    await remountInspectorPanel(page, "Plugins", "Journal");
    await page.getByRole("button", { name: "Sheet builder", exact: true }).click();
  };
  await dialog.getByRole("button", { name: /Cloudbreak Crew/ }).click();
  const downloading = page.waitForEvent("download");
  await button("Download draft").click();
  const file = await downloading;
  await field("System name").fill("My private design");
  await button("Try Ride the gale").click();
  await expect(number("Sample Spark")).toHaveValue("2");
  await tab("Fields").click();
  await field("Field label").fill("");
  await expect(dialog.getByText("Draft saved on this device.")).toBeVisible();
  await reopen();
  await expect(field("System name")).toHaveValue("My private design");
  await expect(dialog.getByText("Draft restored from this device.")).toBeVisible();
  await tab("Fields").click();
  await expect(field("Field label")).toHaveValue("");
  await expect(number("Sample Spark")).toHaveValue("3");
  await field("Field label").fill("Resolve");
  const kept = await copies();
  expect(kept).toHaveLength(1);
  await field("Field label").fill("https://private.example.test/map");
  await expect(dialog.getByText(/Autosave paused/)).toBeVisible();
  expect(await copies()).toEqual(kept);
  await dialog.locator('input[type="file"]').setInputFiles(await file.path());
  await button("Replace draft").click();
  await field("System name").fill("Temporary file edit");
  await button("Undo design change").click();
  await button("Redo design change").click();
  expect(await copies()).toEqual(kept);
  await button("Close opened file").click();
  await button("Confirm discard").click();
  await expect(field("System name")).toHaveValue("My private design");
  await button("Discard draft").click();
  await button("Confirm discard").click();
  await expect(dialog.getByRole("button", { name: /Blank sheet/ })).toBeVisible();
  expect(await copies()).toEqual([]);
  expect(writes).toEqual([]);
});

test("the sheet editor and practice preview fit on a phone with motion reduced", async ({ page }, info) => {
  test.setTimeout(70_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { dialog, button, field, tab, select } = await studio(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.getByRole("button", { name: /Blank sheet/ }).click();
  await field("System name").fill("Inkbound");
  await tab("Fields").click();
  await button("Add field").click();
  await field("Field label").fill("Calling");
  await select("Field type").selectOption("choice");
  await dialog.getByRole("textbox", { name: "Choice 1", exact: true }).fill("Scholar");
  await dialog.getByRole("textbox", { name: "Choice 2", exact: true }).fill("Rebel");
  await expect(button("Download draft")).toBeEnabled();
  await capture(page, info, "builder-fields-phone");
  await tab("Rolls").click();
  await button("Add roll").click();
  await field("Roll label").fill("Listen");
  await select("Die").selectOption("8");
  await tab("Preview").click();
  await select("Sample Calling").selectOption("Rebel");
  await button("Try Listen").click();
  await expect(dialog.getByLabel("Sheet preview")).toContainText("1d8");
  await expect(button("Review setup")).toBeInViewport();
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await dialog.getByLabel("Sheet preview").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await capture(page, info, "builder-preview-phone");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
