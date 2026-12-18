import { randomUUID } from "node:crypto";
import { expect, test, type Locator } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectEmberTable, tableSeat } from "./table-seats.js";

test("recent public dice survive reload on this seat while private rolls and legacy shortcuts stay out", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.addInitScript(() => localStorage.setItem("otte:savedDiceFormulas", JSON.stringify(["8d6+337"])));
  await tableSeat(page, "player");
  await selectInspectorPanel(page, "Chat");
  const choices = page.getByRole("combobox", { name: "Saved dice formula", exact: true });
  const formula = page.getByRole("textbox", { name: "Dice formula", exact: true });
  const visibility = page.getByRole("combobox", { name: "Dice roll visibility", exact: true });
  const submit = page.getByRole("button", { name: "Roll dice", exact: true });
  const recent = choices.locator('optgroup[label="Recent public rolls on this device"] option');
  await expect(choices).not.toContainText("8d6+337");
  await expect(recent).toHaveCount(0);
  let requests = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/dice/roll")) requests++;
  });
  for (const [value, audience] of [["6d10>=8", "public"], ["4dF+6", "public"], ["1d8+501", "gm_only"]] as const) {
    await visibility.selectOption(audience);
    await formula.fill(value);
    const result = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/dice/roll"));
    await submit.click();
    const response = await result;
    expect(response.ok(), await response.text()).toBe(true);
    if (audience === "public") await expect(recent.first()).toHaveText(value);
  }
  await expect(recent).toHaveText(["4dF+6", "6d10>=8"]);
  await page.reload();
  await expectEmberTable(page);
  await selectInspectorPanel(page, "Chat");
  await expect(recent).toHaveText(["4dF+6", "6d10>=8"]);
  await expect(choices).not.toContainText("1d8+501");
  await expect(choices).not.toContainText("8d6+337");
  await choices.selectOption("6d10>=8");
  await expect(formula).toHaveValue("6d10>=8");
  await expect(visibility).toHaveValue("gm_only");
  expect(requests).toBe(3);
});

test("a GM recovers local drafts and dice settings without publishing or retaining a whisper", async ({ page }, info) => {
  test.setTimeout(90_000);
  const id = randomUUID().slice(0, 8);
  const publicText = "Next session " + id;
  const secret = "Private note " + id;
  const card = "The sky bridge " + id;
  const encounter = "Fog descends " + id;
  const macro = "Cross the river " + id;
  await page.setViewportSize({ width: 1366, height: 900 });
  await tableSeat(page, "gm");
  await selectInspectorPanel(page, "Chat");
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && /\/(?:chat\/messages|dice\/roll|card-decks|rollable-tables|dice-macros)(?:[/?]|$)/.test(request.url())) {
      writes.push(request.url());
    }
  });
  const composer = page.getByRole("textbox", { name: "Chat message", exact: true });
  const dice = page.getByRole("textbox", { name: "Dice formula", exact: true });
  const visibility = page.getByRole("combobox", { name: "Dice roll visibility", exact: true });
  const decks = page.getByRole("dialog", { name: "Card decks", exact: true });
  const tables = page.locator("details.rollable-tables");
  const macros = page.getByRole("dialog", { name: "Dice macros", exact: true });
  const macroFormula = macros.getByRole("textbox", { name: "Formula", exact: true });
  const button = (dialog: Locator, name: string) => dialog.getByRole("button", { name, exact: true });
  const drafts = () => page.evaluate(() => Object.entries(localStorage)
    .filter(([key]) => /^otte:draft:(?:chat|macro|deck|table|dice):/.test(key))
    .map(([, value]) => value).join("\n"));
  async function newDeck() {
    await page.getByRole("button", { name: "Card decks", exact: true }).click();
    await expect(decks).toBeVisible();
    if (await button(decks, "New deck").count()) await button(decks, "New deck").click();
  }
  async function newTable() {
    await tables.locator("summary").click();
    await button(tables, "New table").click();
  }
  async function newMacro() {
    await page.getByRole("button", { name: "Macros", exact: true }).click();
    await button(macros, "New macro").click();
  }
  async function reload() {
    await page.reload();
    await expectEmberTable(page);
    await selectInspectorPanel(page, "Chat");
  }

  await visibility.selectOption("gm_only");
  await dice.fill("6d10>=8");
  await composer.fill(publicText);
  await newDeck();
  await button(decks, "Custom deck").click();
  await decks.getByLabel("Card name", { exact: true }).fill(card);
  expect(await drafts()).toContain(card);
  await button(decks, "Playing cards").click();
  expect(await drafts()).not.toContain(card);
  await button(decks, "Custom deck").click();
  await button(decks, "Close card decks").click();
  await newTable();
  await tables.getByLabel("Table name").fill("Rumors");
  await tables.getByLabel("Result 1", { exact: true }).fill(encounter);
  await button(tables, "Close table").click();
  await tables.locator("summary").click();
  await newMacro();
  await macros.getByLabel("Macro name", { exact: true }).fill(macro);
  await button(macros, "Campaign").click();
  await macroFormula.fill("{@ask.dice}d6");
  await button(macros, "Close dice macros").click();
  await button(macros, "Keep draft").click();
  const saved = await drafts();
  for (const value of [publicText, encounter, card, macro, "6d10>=8"]) expect(saved).toContain(value);
  expect(writes).toEqual([]);

  await reload();
  await expect(composer).toHaveValue(publicText);
  await expect(page.getByText("Public draft restored · Review before sending")).toBeVisible();
  await expect(dice).toHaveValue("6d10>=8");
  await expect(visibility).toHaveValue("gm_only");
  await newDeck();
  await expect(decks.getByLabel("Card name", { exact: true })).toHaveValue(card);
  await expect(decks).toContainText("Draft restored from this device");
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("deck-draft-recovery.png") });
  await button(decks, "Discard draft").click();
  if (await button(decks, "Close card decks").count()) await button(decks, "Close card decks").click();
  await newTable();
  await expect(tables.getByLabel("Result 1", { exact: true })).toHaveValue(encounter);
  await button(tables, "Discard draft").click();
  await tables.locator("summary").click();
  await newMacro();
  await expect(macros.getByLabel("Macro name", { exact: true })).toHaveValue(macro);
  await expect(macroFormula).toHaveValue("{@ask.dice}d6");
  await expect(button(macros, "Campaign")).toHaveAttribute("aria-pressed", "true");
  await expect(button(macros, "GM only")).toHaveAttribute("aria-pressed", "true");
  await button(macros, "Close dice macros").click();
  await button(macros, "Discard").click();
  await composer.fill('/w "Demo Player" ' + secret);
  await expect(page.getByText("Whisper to Demo Player · Moderators can read")).toBeVisible();
  const cleared = await drafts();
  for (const value of [publicText, secret, card, encounter, macro]) expect(cleared).not.toContain(value);
  await reload();
  await expect(composer).toHaveValue("");
  await expect(visibility).toHaveValue("gm_only");
  expect(writes).toEqual([]);
});
