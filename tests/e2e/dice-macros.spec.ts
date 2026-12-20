import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { blockNextDraftRemoval } from "./device-drafts.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { draftContains, withPendingSnapshot } from "./pending-snapshot.js";
import { tableApi, tableSeat } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const mutation = () => ({ "idempotency-key": "macro:" + randomUUID() });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Dice macros" });
const button = (page: Page, name: string) => dialog(page).getByRole("button", { name, exact: true });
const launch = (page: Page) => page.getByRole("button", { name: "Macros", exact: true }).click();
const rolled = (page: Page) => page.waitForResponse((response) =>
  response.request().method() === "POST" && response.url().endsWith("/dice/roll"));
async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}
async function removeMacro(page: Page, name: string) {
  const saved = await page.request.get(campaign + "/dice-macros");
  expect(saved.ok(), await saved.text()).toBe(true);
  for (const macro of await saved.json()) {
    if (macro.name !== name) continue;
    const removed = await page.request.delete(tableApi + "/dice-macros/" + macro.id, {
      params: { expectedUpdatedAt: macro.updatedAt }, headers: mutation(),
    });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
}

test("repair preserves the original file and a missing draft cannot close a macro editor", async ({ page }, info) => {
  test.slow();
  await page.setViewportSize({ width: 1366, height: 900 });
  await tableSeat(page, "player");
  await selectInspectorPanel(page, "Chat");
  await launch(page);
  const form = dialog(page);
  const title = form.getByRole("textbox", { name: "Macro name", exact: true });
  await button(page, "New macro").click();
  await title.fill("Camp watch");
  await form.getByRole("textbox", { name: "Formula", exact: true }).fill("2d6");
  await button(page, "Save macro").click();
  await expect(button(page, "Review Camp watch")).toBeVisible();
  const original = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.startsWith("otte:personalMacros:1:"))!;
    const value = JSON.stringify([...JSON.parse(localStorage.getItem(key)!), { damaged: "not a formula" }]);
    localStorage.setItem(key, value);
    window.dispatchEvent(new StorageEvent("storage", { key, newValue: value, storageArea: localStorage }));
    return value;
  });
  await expect(form).toContainText("Repair keeps 1 readable macro");
  const download = page.waitForEvent("download");
  await button(page, "Save original macro data").click();
  expect(await readFile(await (await download).path(), "utf8")).toBe(original);
  await expect(button(page, "Repair personal macros")).toBeDisabled();
  await form.getByRole("checkbox", { name: /I have the original file/ }).check();
  await capture(page, info, "macro-repair");
  await button(page, "Repair personal macros").click();
  await expect(form.getByText("Personal macro backups")).toBeVisible();
  await expect(button(page, "Review Camp watch")).toBeVisible();

  await button(page, "New macro").click();
  await title.fill("Retry discard");
  await blockNextDraftRemoval(page, "macro");
  await button(page, "Back to macros").click();
  await button(page, "Discard").click();
  await expect(title).toHaveValue("Retry discard");
  await expect(form).toContainText("Couldn’t remove the draft from this device");
  await button(page, "Discard").click();
  await button(page, "New macro").click();
  await expect(title).toHaveValue("");
  await title.fill("Do not lose");
  await button(page, "Close dice macros").click();
  await expect(button(page, "Keep draft")).toBeVisible();
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.startsWith("otte:draft:macro:"))!;
    localStorage.removeItem(key);
  });
  await button(page, "Keep draft").click();
  await expect(form).toContainText("The saved draft changed");
  await expect(title).toHaveValue("Do not lose");
  await button(page, "Close dice macros").click();
  await button(page, "Discard").click();
  await expect(title).toHaveValue("Do not lose");
  await button(page, "Leave without deleting").click();
  await expect(form).not.toBeVisible();
});

test.describe("variable dice on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" });

  test("a player can carry a personal macro backup to a phone without sending or rolling anything", async ({ page }, info) => {
    test.slow();
    await tableSeat(page, "player");
    await page.getByRole("button", { name: "Chat · full screen" }).tap();
    await launch(page);
    const form = dialog(page);
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET" && /\/(?:dice-macros|dice\/roll|chat)(?:\?|\/|$)/.test(request.url())) writes.push(request.method());
    });
    const macro = { name: "Quiet watch", formula: "/gmroll 1d20+@ask.bonus", visibility: "gm_only" };
    const backup = { format: "open-tabletop/personal-macros", version: 1,
      macros: [macro, { name: "Leave this one", formula: "2d6", visibility: "public" }] };
    await form.getByText("Personal macro backups", { exact: true }).tap();
    const file = form.getByLabel("Review macro backup");
    await file.setInputFiles({ name: "macros.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
    await expect(form.getByRole("checkbox", { name: /Quiet watch.*GM only/ })).toBeChecked();
    await expect(button(page, "Review Quiet watch")).toHaveCount(0);
    await form.getByRole("checkbox", { name: /Leave this one/ }).uncheck();
    expect(await form.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await capture(page, info, "personal-macros-phone");
    await button(page, "Add selected (1)").tap();
    await expect(button(page, "Review Quiet watch")).toBeVisible();
    await expect(button(page, "Review Leave this one")).toHaveCount(0);
    const download = page.waitForEvent("download");
    await button(page, "Save macro backup").tap();
    const saved = await (await download).path();
    await file.setInputFiles(saved);
    await expect(form.getByText("All macros in this backup are already on this device.")).toBeVisible();
    await button(page, "Review Quiet watch").tap();
    await expect(button(page, "Roll for GM")).toBeVisible();
    await expect(button(page, "Roll for everyone")).toHaveCount(0);
    expect(writes).toEqual([]);
  });

  test("a player builds a pool, reviews both variable limits and sends only the chosen roll", async ({ page }, info) => {
    const name = "Scouting " + randomUUID().slice(0, 6);
    const template = "{@ask.Focus_dice}d10>={@ask.Goal} + @ask.Bonus";
    await tableSeat(page, "player");
    await page.getByRole("button", { name: "Chat · full screen" }).tap();
    await launch(page);
    const form = dialog(page);
    let posts = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/dice/roll")) posts++;
    });
    await button(page, "New macro").tap();
    await form.getByRole("textbox", { name: "Macro name", exact: true }).fill(name);
    await form.getByText("Variable dice and pools", { exact: true }).tap();
    const countPrompt = form.getByRole("textbox", { name: "Dice count prompt", exact: true });
    await countPrompt.fill("Focus dice");
    await countPrompt.press("Enter");
    await form.getByRole("textbox", { name: "Target face prompt", exact: true }).fill("Goal");
    await expect(form).toContainText("{@ask.Focus_dice}d10>={@ask.Goal}");
    expect(await form.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await button(page, "Replace formula").scrollIntoViewIfNeeded();
    await capture(page, info, "macro-builder-phone");
    await button(page, "Replace formula").tap();
    await button(page, "Add prompt").tap();
    await expect(form.getByRole("textbox", { name: "Formula", exact: true })).toHaveValue(template);
    await button(page, "Public").tap();
    await button(page, "Save macro").tap();
    await button(page, "Review " + name).tap();
    const dice = form.getByRole("spinbutton", { name: "Focus dice", exact: true });
    const goal = form.getByRole("spinbutton", { name: "Goal", exact: true });
    const submit = button(page, "Roll for everyone");
    await expect(dice).toHaveValue("");
    await expect(goal).toHaveValue("");
    await expect(dice).toHaveAttribute("max", "1000");
    await expect(goal).toHaveAttribute("max", "10");
    await expect(submit).toBeDisabled();
    await dice.fill("0");
    await goal.fill("8");
    await expect(submit).toBeDisabled();
    await dice.fill("5");
    await goal.fill("11");
    await expect(submit).toBeDisabled();
    await goal.fill("8");
    await form.getByRole("spinbutton", { name: "Bonus", exact: true }).fill("-1");
    await expect(form).toContainText("5d10>=8-1");
    await capture(page, info, "macro-pool-review-phone");
    expect(posts).toBe(0);
    const result = rolled(page);
    await submit.tap();
    const response = await result;
    expect(response.ok(), await response.text()).toBe(true);
    expect(response.request().postDataJSON()).toMatchObject({
      formula: "5d10>=8-1", visibility: "public", expectedUserId: "usr_demo_player",
      macro: { template, inputs: [{ name: "Focus_dice", value: 5 }, { name: "Goal", value: 8 }, { name: "Bonus", value: -1 }] },
    });
    await expect(form).toBeHidden();
    expect(posts).toBe(1);
    expect(response.request().postData()).not.toContain(name);
  });
});

test("a GM builds a shared macro and a phone player reviews their current sheet before rolling", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const phone = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! }, reducedMotion: "reduce",
    viewport: { width: 390, height: 844 } });
  const player = await phone.newPage();
  const id = randomUUID().slice(0, 6);
  const name = "Hold the bridge " + id;
  let actorUrl = "";
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await tableSeat(page, "gm");
    const current = await (await page.request.get(campaign)).json();
    const created = await page.request.post(campaign + "/actors", { headers: mutation(), data: {
      name: "Mara " + id, ownerUserId: "usr_demo_player", systemId: "dnd-5e-srd", type: "npc", expectedUpdatedAt: current.updatedAt,
      data: { ruleset: "SRD 5.2.1", hp: { current: 12, max: 12 }, conditions: [],
        attributes: { strength: 14, dexterity: 12, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 } },
    } });
    expect(created.ok(), await created.text()).toBe(true);
    const actor = await created.json();
    actorUrl = tableApi + "/actors/" + actor.id;
    await tableSeat(player, "player");
    await player.getByRole("button", { name: "Chat · full screen" }).click();
    await launch(player);
    await selectInspectorPanel(page, "Chat");
    await launch(page);
    await button(page, "New macro").click();
    await dialog(page).getByRole("textbox", { name: "Macro name", exact: true }).fill(name);
    await button(page, "Campaign").click();
    await expect(button(page, "GM only")).toHaveAttribute("aria-pressed", "true");
    await button(page, "Public").click();
    await dialog(page).getByRole("textbox", { name: "Formula", exact: true }).fill("1d20");
    await dialog(page).getByRole("combobox", { name: "Sample character", exact: true }).selectOption(actor.id);
    await dialog(page).getByRole("combobox", { name: "Add sheet field", exact: true }).selectOption("attributes.strength");
    await dialog(page).getByRole("textbox", { name: "Ask each roll", exact: true }).fill("bonus");
    await button(page, "Add prompt").click();
    await expect(dialog(page).getByRole("textbox", { name: "Formula", exact: true })).toHaveValue("1d20 + @attributes.strength + @ask.bonus");
    await capture(page, info, "macro-editor");
    const stored = () => draftContains(page, "macro", name);
    expect(await stored()).toBe(true);
    const saved = await withPendingSnapshot(page, campaign + "/dice-macros", () => button(page, "Save macro").click(), async () => {
      await expect.poll(stored).toBe(false);
      await expect(button(page, "Close dice macros")).toBeDisabled();
    });
    const entry = await saved.json();
    await expect(button(page, "Review " + name)).toBeVisible();
    await capture(page, info, "macro-library");
    await button(page, "Close dice macros").click();

    await expect(button(player, "Copy " + name)).toBeVisible();
    await expect(button(player, "Edit " + name)).toHaveCount(0);
    await button(player, "Review " + name).click();
    await dialog(player).getByRole("combobox", { name: "Character", exact: true }).selectOption(actor.id);
    await dialog(player).getByRole("spinbutton", { name: "Bonus" }).fill("-1");
    await button(player, "Advantage").click();
    await expect(dialog(player)).toContainText("2d20kh1+2-1");
    await expect(dialog(player)).toContainText("Possible total 2 to 21");
    const edited = await page.request.patch(actorUrl, { headers: mutation(), data: {
      name: "Mara of the Vale " + id, expectedUpdatedAt: actor.updatedAt,
    } });
    expect(edited.ok(), await edited.text()).toBe(true);
    await expect(button(player, "Roll for everyone")).toBeDisabled();
    await button(player, "Use current values").click();
    await expect(button(player, "Roll for everyone")).toBeEnabled();
    expect(await dialog(player).evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await capture(player, info, "macro-review-phone");
    const result = rolled(player);
    await button(player, "Roll for everyone").click();
    const response = await result;
    expect(response.ok(), await response.text()).toBe(true);
    expect(response.request().postDataJSON()).toMatchObject({
      formula: "2d20kh1+2-1", visibility: "public", expectedUserId: "usr_demo_player",
      macro: { macroId: entry.id, expectedMacroUpdatedAt: entry.updatedAt, d20: "advantage", actorId: actor.id,
        expectedActorUpdatedAt: (await edited.json()).updatedAt, inputs: [{ name: "bonus", value: -1 }] },
    });
    await expect(dialog(player)).toBeHidden();
    const resultCard = page.locator(".chat-roll-summary").filter({ hasText: name });
    await expect(resultCard).toContainText("2d20kh1+2-1");
    await expect(resultCard).not.toContainText("@");
    await resultCard.click();
    await expect(page.getByRole("button", { name: "Roll again", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Replay recorded roll" }).click();
    await expect(page.getByText("Replay matched total", { exact: false })).toBeVisible();
  } finally {
    await phone.close();
    await removeMacro(page, name);
    if (actorUrl) {
      const fresh = await (await page.request.get(actorUrl)).json();
      const removed = await page.request.delete(actorUrl, { headers: mutation(), params: { expectedUpdatedAt: fresh.updatedAt } });
      expect(removed.ok(), await removed.text()).toBe(true);
    }
  }
});

test("GM shortcuts stay private in pinned chat, keyboard, offline retry, roll history and the palette", async ({ page, browser, baseURL }, info) => {
  // Two seats plus a loss of connectivity, outbox recovery and a full reload.
  test.setTimeout(180_000);
  const other = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  const player = await other.newPage();
  const name = "Hidden reaction " + randomUUID().slice(0, 6);
  const personal = "My defense " + randomUUID().slice(0, 6);
  const formula = "1d8+673";
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    await selectInspectorPanel(player, "Chat");
    await selectInspectorPanel(page, "Chat");
    const tray = page.getByRole("textbox", { name: "Dice formula", exact: true });
    const before = await tray.inputValue();
    await launch(page);
    await button(page, "New macro").click();
    await dialog(page).getByRole("textbox", { name: "Macro name", exact: true }).fill(name);
    await button(page, "Campaign").click();
    await dialog(page).getByRole("textbox", { name: "Formula", exact: true }).fill(formula);
    await button(page, "Save macro").click();
    await button(page, "Pin " + name).click();
    await button(page, "Slot 5 empty").click();
    await expect(dialog(page)).toContainText("Pinned to slot 5");
    await button(page, "Close dice macros").click();
    await page.getByRole("combobox", { name: "Saved dice formula", exact: true }).selectOption({ label: name + " · GM only" });
    await expect(button(page, "Public")).toHaveCount(0);
    await expect(button(page, "Roll for GM")).toBeVisible();
    await button(page, "Close dice macros").click();
    await expect(tray).toHaveValue(before);
    await page.getByRole("button", { name: "Pin chat", exact: true }).click();
    const dock = page.locator("#table-chat-dock");
    const chat = dock.getByRole("textbox", { name: "Chat message" });
    await chat.fill("/macro " + name);
    await chat.press("Enter");
    await expect(button(page, "Roll for GM")).toBeVisible();
    await capture(page, info, "macro-gm");
    await button(page, "Close dice macros").click();
    await chat.fill("/r /gmroll " + formula);
    await chat.press("Enter");
    await expect(chat).toHaveValue("/r /gmroll " + formula);
    await chat.clear();
    const slot = page.getByRole("button", { name: "Slot 5: " + name + " (GM only)", exact: true });
    await expect(slot).toBeEnabled();
    await page.context().setOffline(true);
    await expect(dock.getByRole("button", { name: /Outbox · Offline/ })).toBeVisible();
    await slot.press("5");
    await dock.getByRole("button", { name: /Outbox · 1 queued/ }).click();
    await expect(page.getByRole("dialog", { name: "Table outbox" })).toContainText("Roll · GM only");
    await page.getByRole("button", { name: "Close outbox" }).click();
    const result = rolled(page);
    await page.context().setOffline(false);
    const response = await result;
    expect(response.ok(), await response.text()).toBe(true);
    const record = await response.json();
    expect(record).toMatchObject({ label: name, formula, visibility: "gm_only" });
    expect(response.request().headers()["idempotency-key"]).toBeTruthy();
    expect(response.request().postDataJSON()).toMatchObject({
      expectedUserId: "usr_demo_gm", visibility: "gm_only", macro: { visibility: "gm_only" },
    });
    await dock.getByRole("button", { name: "Unpin chat" }).click();
    await page.locator(".chat-roll-summary").filter({ hasText: name }).click();
    await page.getByRole("button", { name: "Roll again", exact: true }).click();
    await expect(button(page, "Public")).toHaveCount(0);
    const repeated = rolled(page);
    await button(page, "Roll for GM").click();
    expect(await (await repeated).json()).toMatchObject({ label: "Table roll", formula, visibility: "gm_only" });
    await expect(dialog(page)).toBeHidden();

    await tray.fill("/gmroll 1d6+574");
    await page.getByRole("button", { name: "Save dice formula" }).click();
    await dialog(page).getByRole("textbox", { name: "Macro name", exact: true }).fill(personal);
    await expect(button(page, "This device")).toHaveAttribute("aria-pressed", "true");
    await expect(button(page, "Public")).toHaveCount(0);
    await button(page, "Save macro").click();
    await expect(button(page, "Review " + personal)).toBeVisible();
    await button(page, "Close dice macros").click();
    await page.reload();
    await page.getByRole("button", { name: "Open command palette" }).click();
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await palette.getByRole("combobox", { name: "Command palette search" }).fill(personal);
    const fromPalette = rolled(page);
    await palette.getByRole("option", { name: new RegExp(personal) }).click();
    const personalRoll = await fromPalette;
    expect(await personalRoll.json()).toMatchObject({ label: "Table roll", formula: "1d6+574", visibility: "gm_only" });
    expect(personalRoll.request().postData()).not.toContain(personal);
    expect(await (await page.request.get(campaign + "/dice-macros")).text()).not.toContain(personal);

    await launch(player);
    await expect(dialog(player).getByRole("searchbox", { name: "Search macros" })).toBeVisible({ timeout: 15_000 });
    const library = await player.request.get(campaign + "/dice-macros");
    expect(library.ok(), await library.text()).toBe(true);
    for (const secret of [name, formula, personal, "1d6+574"]) expect(await library.text()).not.toContain(secret);
    await expect(dialog(player)).not.toContainText(name);
    await expect(dialog(player)).not.toContainText(personal);
    await button(player, "Close dice macros").click();
    const view = await player.request.get(campaign + "/snapshot");
    expect(view.ok(), await view.text()).toBe(true);
    for (const value of [record.id, name, formula, personal, "1d6+574"]) expect(await view.text()).not.toContain(value);
  } finally {
    await page.context().setOffline(false);
    await other.close();
    await removeMacro(page, name);
  }
});
