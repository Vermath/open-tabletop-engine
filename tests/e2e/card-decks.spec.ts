import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { blockNextDraftRemoval } from "./device-drafts.js";
import { expectReadablePrimaryHover, selectInspectorPanel } from "./inspector-navigation.js";
import { routeOnce } from "./route-once.js";
import { expectEmberTable, tableApi, tableRoute, tableSeat } from "./table-seats.js";

const collection = tableApi + "/campaigns/camp_demo/card-decks";

function cards(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Card decks", exact: true });
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  const hand = dialog.getByRole("group", { name: "Hand cards" }).getByRole("button");
  const table = dialog.getByRole("group", { name: "Played cards" }).getByRole("button");
  const deck = dialog.getByRole("combobox", { name: "Campaign deck" });
  const launch = page.getByRole("button", { name: "Card decks", exact: true });
  async function open() {
    await launch.click();
    // The deck editor is a deferred module, including when launched from a phone.
    await expect(dialog).toBeVisible({ timeout: 15_000 });
  }
  async function create(name: string) {
    await open();
    if (await button("New deck").count()) await button("New deck").click();
    await dialog.getByLabel("Deck name").fill(name);
  }
  async function remove() {
    await button("Edit deck").click();
    await button("Delete deck").click();
    await button("Confirm deletion").click();
    await expect(button("Confirm deletion")).toHaveCount(0);
  }
  return { dialog, deck, launch, button, hand, table, open, create, remove };
}

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

async function checkWidth(dialog: Locator) {
  expect(await dialog.evaluate((root) => {
    const rect = root.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= window.innerWidth &&
      [root, ...root.querySelectorAll(".deck-play-area, .deck-editor-fields, .deck-tray")].every((node) => node.scrollWidth <= node.clientWidth + 1);
  })).toBe(true);
}

test("two seats deal, pass, play blind, reveal, discard and recover their private hands", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const phone = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! }, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const peer = await phone.newPage();
  const name = "High card " + randomUUID().slice(0, 6);
  const gm = cards(page), player = cards(peer);
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await tableSeat(page, "gm");
    await tableSeat(peer, "player");
    await selectInspectorPanel(page, "Chat");
    await peer.getByRole("button", { name: "Chat · full screen" }).click();
    await gm.create(name);
    await capture(page, info, "playing-card-builder");
    await gm.button("Create deck").click();
    await expect(gm.dialog.getByText("54 / 54 left")).toBeVisible();
    const deckId = await gm.deck.inputValue();
    await player.open();
    await player.deck.selectOption(deckId);
    await expect(player.button("Deal")).toHaveCount(0);

    await gm.button("Shuffle").click();
    await gm.button("Shuffle now").click();
    await expect(gm.dialog.getByText("Draw pile shuffled")).toBeVisible();
    await gm.button("Deal").click();
    const seats = gm.dialog.getByRole("group", { name: "Recipients" });
    for (const box of await seats.getByRole("checkbox").all()) await box.uncheck();
    await seats.getByLabel("Demo GM").check();
    await seats.getByLabel("Demo Player").check();
    await gm.dialog.getByLabel("Cards per seat").selectOption("4");
    await gm.button("Deal now").click();
    await expect(gm.hand).toHaveCount(4);
    await expect(player.hand).toHaveCount(4);
    await expect(gm.dialog.getByText("46 / 54 left")).toBeVisible();
    const hidden = await player.hand.first().getAttribute("aria-label");
    expect(hidden).toBeTruthy();
    await player.hand.first().click();
    await checkWidth(player.dialog);
    await capture(peer, info, "private-hand-phone");
    await player.button("Play face down").click();
    await expect(gm.table).toHaveAttribute("aria-label", "Face-down card");
    await expect(gm.button(hidden!)).toHaveCount(0);
    await expect(gm.dialog).not.toContainText(hidden!);
    const snapshot = await page.request.get(collection);
    expect(snapshot.ok()).toBe(true);
    const gmDeck = (await snapshot.json()).find((entry: { id: string }) => entry.id === deckId);
    expect(JSON.stringify(gmDeck)).not.toContain(hidden!);
    await gm.hand.first().click();
    await checkWidth(gm.dialog);
    await capture(page, info, "card-table");
    await gm.button("Play face up").click();
    await expect(player.table).toHaveCount(2);
    await gm.button("Reveal all").click();
    await gm.button("Reveal now").click();
    await expect(player.table.first()).toHaveAttribute("aria-label", hidden!);
    await player.table.first().click();
    await player.button("Discard").click();
    await expect(gm.table).toHaveCount(1);
    await gm.button("Show discard pile").click();
    await expect(gm.dialog.getByRole("group", { name: "Discarded cards" }).getByRole("button", { name: hidden! })).toBeVisible();
    await gm.button("Back to table").click();

    const passed = await player.hand.first().getAttribute("aria-label");
    await player.hand.first().click();
    await player.dialog.getByLabel("Give to").selectOption({ label: "Demo GM" });
    await player.button("Pass privately").click();
    await expect(gm.hand).toHaveCount(4);
    await expect(gm.button(passed!)).toBeVisible();
    await expect(player.hand).toHaveCount(2);
    const retained = await player.hand.first().getAttribute("aria-label");
    await peer.reload();
    await expectEmberTable(peer);
    if (!(await player.launch.isVisible())) await peer.getByRole("button", { name: "Chat · full screen" }).click();
    await player.open();
    await player.deck.selectOption(deckId);
    await expect(player.hand.first()).toHaveAttribute("aria-label", retained!);
    await player.button("Draw").click();
    await expect(player.hand).toHaveCount(3);
    await expect(gm.dialog.getByText("45 / 54 left")).toBeVisible();
    await gm.button("Recall").click();
    await gm.button("Recall and shuffle").click();
    await expect(player.dialog.getByText("54 / 54 left")).toBeVisible();
    await expect(player.hand).toHaveCount(0);
    await expect(gm.table).toHaveCount(0);
    await gm.remove();
    await expect(player.dialog.locator("option", { hasText: name })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(gm.dialog).toBeHidden();
    await expect(gm.launch).toBeFocused();
    await expect(page.getByLabel("Chat messages")).toContainText(name + " · Revealed " + hidden);
  } finally {
    await phone.close();
  }
});

test("a phone player and GM privately trade only the offered cards after a fresh review", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const phone = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! },
    viewport: { width: 390, height: 844 }, reducedMotion: "reduce", hasTouch: true });
  const peer = await phone.newPage();
  const gm = cards(page), player = cards(peer);
  const name = "Market day " + randomUUID().slice(0, 6);
  const headers = () => ({ "idempotency-key": randomUUID() });
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await tableSeat(page, "gm");
    const created = await page.request.post(collection, { headers: headers(), data: {
      name, visibility: "public", allowPlayerDraw: false, back: "jade", contents: { kind: "standard", jokers: false },
    } });
    expect(created.ok(), await created.text()).toBe(true);
    const { id, updatedAt } = await created.json();
    const deal = await page.request.post(collection + "/" + id + "/actions", { headers: headers(),
      data: { expectedUpdatedAt: updatedAt, action: { type: "deal", count: 2, userIds: ["usr_demo_gm", "usr_demo_player"] } } });
    expect(deal.ok(), await deal.text()).toBe(true);
    const { hand } = await deal.json();
    await tableSeat(peer, "player");
    await selectInspectorPanel(page, "Chat");
    await peer.getByRole("button", { name: "Chat · full screen" }).click();
    await gm.open();
    await gm.deck.selectOption(id);
    await player.open();
    await player.deck.selectOption(id);
    await expect(player.hand).toHaveCount(2);
    const offered = await player.hand.first().getAttribute("aria-label");
    const retained = await player.hand.last().getAttribute("aria-label");
    await player.hand.first().click();
    await player.dialog.getByLabel("Give to").selectOption({ label: "Demo GM" });
    await expect(player.button("Pass privately")).toBeEnabled();
    await player.button("Offer trade").click();
    await expect(player.dialog.getByRole("region", { name: "Offer a trade" })).toContainText(offered!);
    await expect(gm.button("Private trades · 1")).toHaveCount(0);
    await player.button("Send offer").click();
    await player.button("Private trades · 1").click();
    await expect(player.dialog).toContainText("Waiting for Demo GM");
    await gm.button("Private trades · 1").click();
    const review = gm.dialog.getByRole("region", { name: "Private trades" });
    await expect(review).toContainText(offered!);
    await expect(gm.dialog).not.toContainText(retained!);
    await expect(gm.button("Offer return card")).toBeDisabled();
    await review.getByRole("combobox", { name: "Return card" }).selectOption(hand[0].id);
    await capture(page, info, "trade-response");
    await gm.button("Offer return card").click();
    await expect(player.button("Review current trade")).toBeVisible();
    await expect(player.button("Accept trade")).toHaveCount(0);
    await expect(player.hand.first()).toHaveAttribute("aria-label", offered!);
    await player.button("Review current trade").click();
    await expect(player.dialog).toContainText(hand[0].face.name);
    await expect(player.dialog).not.toContainText(hand[1].face.name);
    await expect(gm.hand.first()).toHaveAttribute("aria-label", hand[0].face.name);
    await checkWidth(player.dialog);
    await expectReadablePrimaryHover(player.button("Accept trade"));
    await capture(peer, info, "trade-review-phone");
    await player.button("Accept trade").click();
    await expect(player.hand.first()).toHaveAttribute("aria-label", hand[0].face.name);
    await expect(gm.hand.first()).toHaveAttribute("aria-label", offered!);
    await expect(player.hand.last()).toHaveAttribute("aria-label", retained!);
    await expect(gm.hand.last()).toHaveAttribute("aria-label", hand[1].face.name);
    await expect(gm.button("Private trades · 1")).toHaveCount(0);
    await gm.button("Recall").click();
    await gm.button("Recall and shuffle").click();
    await expect(gm.hand).toHaveCount(0);
    await gm.remove();
    await page.keyboard.press("Escape");
    await expect(page.getByLabel("Chat messages")).not.toContainText(name);
  } finally { await phone.close(); }
});

test("a blind story round keeps concurrent choices private and lets a phone player reconnect for the reveal", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(110_000);
  const phone = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! }, viewport: { width: 375, height: 770 }, reducedMotion: "reduce" });
  const peer = await phone.newPage();
  const gm = cards(page), player = cards(peer);
  const prompt = "What did the innkeeper swear was true?";
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await tableSeat(page, "gm");
    await tableSeat(peer, "player");
    await selectInspectorPanel(page, "Chat");
    await peer.getByRole("button", { name: "Chat · full screen" }).click();
    await gm.create("Lantern stories " + randomUUID().slice(0, 6));
    await gm.button("Custom deck").click();
    await gm.button("Use story deck · 24").click();
    await gm.button("Create deck").click();
    await expect(gm.dialog.getByText("24 / 24 left")).toBeVisible();
    const deckId = await gm.deck.inputValue();
    await player.open();
    await player.deck.selectOption(deckId);
    await gm.button("Deal").click();
    const seats = gm.dialog.getByRole("group", { name: "Recipients" });
    for (const box of await seats.getByRole("checkbox").all()) await box.uncheck();
    await seats.getByLabel("Demo GM").check();
    await seats.getByLabel("Demo Player").check();
    await gm.dialog.getByLabel("Cards per seat").selectOption("3");
    await gm.button("Deal now").click();
    await expect(gm.hand).toHaveCount(3);
    await expect(player.hand).toHaveCount(3);
    const left = await gm.hand.first().getAttribute("aria-label");
    const right = await player.hand.first().getAttribute("aria-label");
    const promptField = gm.dialog.getByRole("textbox", { name: "Prompt" });
    const storedPrompt = () => page.evaluate((id) => {
      const entry = Object.entries(localStorage).find(([key]) =>
        key.includes("otte:draft:deck:") && key.endsWith(":round:" + encodeURIComponent(id) + ":public"));
      return entry ? JSON.parse(entry[1]).value : null;
    }, deckId);
    const start = async () => {
      await gm.button("Start blind round").click();
      await expect(player.dialog.getByRole("heading", { name: prompt })).toBeVisible();
      await expect.poll(storedPrompt).toBeNull();
    };
    await gm.button("Blind round").click();
    await promptField.fill(prompt);
    await expect(gm.dialog.getByText("Draft saved on this device.")).toBeVisible();
    expect(await storedPrompt()).toBe(prompt);
    await page.reload();
    await expectEmberTable(page);
    await selectInspectorPanel(page, "Chat");
    await gm.open();
    await gm.deck.selectOption(deckId);
    await gm.button("Blind round").click();
    await expect(gm.dialog.getByText("Draft restored from this device.")).toBeVisible();
    await expect(promptField).toHaveValue(prompt);
    const snapshot = await page.request.get(collection);
    await expect(snapshot).toBeOK();
    const liveDeck = (await snapshot.json()).find((entry: { id: string }) => entry.id === deckId);
    expect(liveDeck).toBeDefined();
    expect(JSON.stringify(liveDeck)).not.toContain(prompt);
    await expect(player.dialog).not.toContainText(prompt);
    await start();
    await player.button("Answer with " + right).click();
    await expect(gm.dialog.getByText("1 answer in")).toBeVisible();
    await expect(gm.dialog).not.toContainText(right!);
    await gm.button("Cancel round").click();
    await gm.button("Cancel and keep all hands").click();
    await expect(player.hand).toHaveCount(3);
    await gm.button("Blind round").click();
    await expect(promptField).not.toHaveValue(prompt);
    await promptField.fill(prompt);
    await start();
    await Promise.all([gm.button("Answer with " + left).click(), player.button("Answer with " + right).click()]);
    await expect(gm.dialog.getByText("2 answers in")).toBeVisible();
    await expect(player.button("Withdraw answer")).toBeVisible();
    await expect(player.dialog).not.toContainText(left!);
    await expect(gm.dialog).not.toContainText(right!);
    await checkWidth(player.dialog);
    await capture(peer, info, "blind-choice-phone");
    await peer.reload();
    await expectEmberTable(peer);
    if (!(await player.launch.isVisible())) await peer.getByRole("button", { name: "Chat · full screen" }).click();
    await player.open();
    await player.deck.selectOption(deckId);
    await expect(player.button("Your answer · " + right)).toBeDisabled();
    await gm.button("Reveal answers").click();
    const answers = player.dialog.getByRole("group", { name: "Shuffled answers" });
    await expect(answers).toContainText(left!);
    await expect(answers).toContainText(right!);
    await expect(answers).not.toContainText("Demo GM");
    await expect(player.button("Reveal answers")).toHaveCount(0);
    await checkWidth(player.dialog);
    await capture(page, info, "blind-answers");
    await gm.dialog.getByRole("article").filter({ hasText: right! }).getByRole("button", { name: /Choose favorite/ }).click();
    await gm.button("Confirm favorite").click();
    await expect(player.dialog.getByText("You earned one story point")).toBeVisible();
    await capture(peer, info, "blind-favorite-phone");
    await gm.button("End round").click();
    await expect(player.hand).toHaveCount(2);
    await expect(gm.dialog.getByRole("group", { name: "Story points" })).toContainText("Demo Player");
    await gm.button("Clear scores").click();
    await gm.button("Confirm clear").click();
    await expect(player.dialog.getByRole("group", { name: "Story points" })).toHaveCount(0);

    const privatePrompt = "Who has the cellar key?";
    await gm.button("Blind round").click();
    await promptField.fill(privatePrompt);
    await gm.button("Close round setup").click();
    expect(await storedPrompt()).toBe(privatePrompt);
    await gm.button("Edit deck").click();
    await gm.button("Delete deck").click();
    await gm.dialog.getByText("Review private drafts on this device (1)").click();
    await expect(gm.dialog.getByLabel("Public deck prompt")).toHaveValue(privatePrompt);
    await expect(player.dialog).not.toContainText(privatePrompt);
    const clear = gm.dialog.getByRole("checkbox", { name: "Also clear these drafts from this device" });
    await expect(clear).not.toBeChecked();
    await clear.check();
    await gm.button("Keep deck").click();
    expect(await storedPrompt()).toBe(privatePrompt);
    await gm.button("Delete deck").click();
    await expect(clear).not.toBeChecked();
    await clear.check();
    await gm.button("Confirm deletion").click();
    await expect(gm.button("Confirm deletion")).toHaveCount(0);
    await expect.poll(storedPrompt).toBeNull();
  } finally {
    await phone.close();
  }
});

test("a GM resumes deck edits on reload and clears only confirmed saves or deletions", async ({ page, request }) => {
  test.setTimeout(80_000);
  const gm = cards(page);
  const headers = () => ({ "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() });
  const name = "Heirlooms " + randomUUID().slice(0, 6);
  const card = { name: "The Lantern", symbol: "flame", text: "See in the dark.", copies: 2 };
  const design = { name, back: "indigo", visibility: "gm_only", allowPlayerDraw: false, contents: { kind: "custom", cards: [card] } };
  const created = await request.post(collection, { headers: headers(), data: design });
  expect(created.ok(), await created.text()).toBe(true);
  const { id, updatedAt } = await created.json();
  const live = async () => (await (await request.get(collection, { headers: headers() })).json()).find((row: { id: string }) => row.id === id);
  const stored = () => page.evaluate((deckId) => {
    const entry = Object.entries(localStorage).find(([key]) =>
      key.includes("otte:draft:deck:") && key.endsWith(":edit:" + encodeURIComponent(deckId)));
    return entry ? JSON.parse(entry[1]).value : null;
  }, id);
  const blockNextClear = () => blockNextDraftRemoval(page, "deck", id);
  const title = gm.dialog.getByLabel("Deck name", { exact: true });
  const text = gm.dialog.getByRole("textbox", { name: "Card text", exact: true });
  async function edit() {
    await selectInspectorPanel(page, "Chat");
    await gm.open();
    await gm.deck.selectOption(id);
    await gm.button("Edit deck").click();
  }
  try {
    await tableSeat(page, "gm");
    await edit();
    const newName = name + " revised";
    const newText = "Follow the lights to the hidden harbor.";
    await title.fill(newName);
    await text.fill(newText);
    await expect(gm.dialog.getByText("Draft saved on this device.")).toBeVisible();
    const input = { ...design, name: newName, contents: { kind: "custom", cards: [{ ...card, text: newText }] } };
    expect(await stored()).toEqual({ input, expectedUpdatedAt: updatedAt });
    await page.reload();
    await expectEmberTable(page);
    await edit();
    await expect(gm.dialog.getByText("Draft restored from this device.")).toBeVisible();
    await expect(title).toHaveValue(newName);
    await expect(text).toHaveValue(newText);
    expect(await live()).toMatchObject(design);

    await routeOnce(page, tableRoute(collection + "/" + id + "/actions"), (route) =>
      route.fulfill({ status: 400, json: { error: "Deck save rejected" } }));
    await gm.button("Save deck").click();
    await expect(gm.dialog.getByRole("alert")).toBeVisible();
    expect(await stored()).toEqual({ input, expectedUpdatedAt: updatedAt });
    await gm.button("Save deck").click();
    await expect(gm.dialog.getByText("Deck saved", { exact: true })).toBeVisible();
    expect(await live()).toMatchObject(input);
    await expect.poll(stored).toBeNull();

    await gm.button("Edit deck").click();
    await gm.dialog.getByRole("spinbutton", { name: "Copies" }).fill("");
    await gm.dialog.getByText("Import cards or paste a list", { exact: true }).click();
    await gm.dialog.getByRole("textbox", { name: "Card list" }).fill(Array.from({ length: 200 }, (_, i) => "Card " + i).join("\n"));
    await expect(gm.button("Add to draft")).toBeDisabled();
    await expect(gm.button("Replace draft cards")).toBeEnabled();
    await blockNextClear();
    await gm.button("Discard draft").click();
    await expect(gm.dialog.getByRole("alert")).toContainText("Couldn’t remove the draft from this device");
    await expect(gm.dialog.getByRole("spinbutton", { name: "Copies" })).toHaveValue("");
    expect(await stored()).toMatchObject({ input: { contents: { cards: [{ ...card, text: newText, copies: 0 }] } } });
    await gm.button("Discard draft").click();
    await expect(gm.button("Edit deck")).toBeVisible();
    expect(await stored()).toBeNull();

    // A host success and a device failure have different recovery actions.
    const finalName = name + " final";
    await gm.button("Edit deck").click();
    await title.fill(finalName);
    await blockNextClear();
    await gm.button("Save deck").click();
    await expect(gm.dialog.getByRole("alert")).toContainText("Deck saved on the host. Could not clear the local draft.");
    expect(await stored()).toMatchObject({ input: { name: finalName } });
    const saved = await live();
    expect(saved.name).toBe(finalName);
    await gm.button("Edit deck").click();
    await expect(gm.button("Save deck")).toBeDisabled();
    await gm.button("Discard draft").click();
    await expect(gm.button("Edit deck")).toBeVisible();
    expect(await stored()).toBeNull();
    expect((await live()).updatedAt).toEqual(saved.updatedAt);

    await gm.button("Edit deck").click();
    await title.fill(name + " unsaved");
    await gm.button("Delete deck").click();
    await gm.button("Keep deck").click();
    expect(await stored()).toMatchObject({ input: { name: name + " unsaved" } });
    await gm.button("Delete deck").click();
    await gm.button("Confirm deletion").click();
    await expect(gm.button("Confirm deletion")).toHaveCount(0);
    await expect.poll(stored).toBeNull();
    expect(await live()).toBeUndefined();
  } finally {
    const remaining = await live();
    if (remaining) {
      const removed = await request.delete(collection + "/" + id, { headers: headers(), params: { expectedUpdatedAt: remaining.updatedAt } });
      expect(removed.ok(), await removed.text()).toBe(true);
    }
  }
});

test("custom cards carry symbols, effects and copies with locked live settings and stale edit protection", async ({ page }, info) => {
  test.setTimeout(80_000);
  const name = "Fortune " + randomUUID().slice(0, 6);
  const gm = cards(page);
  await tableSeat(page, "gm");
  await selectInspectorPanel(page, "Chat");
  await gm.create(name);
  await gm.button("Custom deck").click();
  await gm.button("Jade").click();
  await gm.dialog.getByLabel("Deck visibility").selectOption("gm_only");
  await gm.dialog.getByLabel("Card name").fill("The Compass");
  await gm.dialog.getByLabel("Symbol").selectOption("star");
  await gm.dialog.getByLabel("Copies").fill("2");
  const cardText = gm.dialog.getByRole("textbox", { name: "Card text", exact: true });
  await cardText.fill("Choose the road that leads home.");
  await capture(page, info, "custom-card-builder");
  const downloading = page.waitForEvent("download");
  await gm.button("Export CSV").click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  await gm.button("Remove card").click();
  const preset = gm.dialog.getByText("Import cards or paste a list", { exact: true });
  await preset.click();
  await gm.dialog.getByLabel("CSV, TSV or text file").setInputFiles({
    name: "fortune.csv", mimeType: "text/csv", buffer: await readFile(await download.path()),
  });
  await gm.button("Add to draft").click();
  await expect(cardText).toHaveValue("Choose the road that leads home.");
  await preset.click();
  await gm.button("Create deck").click();
  await expect(gm.dialog.getByText("2 / 2 left")).toBeVisible();
  const id = await gm.deck.inputValue();
  await gm.button("Draw").click();
  await expect(gm.hand).toHaveCount(1);
  await gm.hand.press("Enter");
  await expect(gm.dialog.getByText("Choose the road that leads home.")).toBeVisible();
  await gm.button("Play face up").click();
  await expect(gm.table).toHaveAttribute("aria-label", "The Compass");
  await gm.button("Edit deck").click();
  await expect(gm.dialog.getByLabel("Deck visibility")).toBeDisabled();
  await expect(gm.dialog.getByLabel("Card name")).toBeDisabled();
  await gm.dialog.getByLabel("Deck name").fill(name + " draft");
  const latest = (await (await page.request.get(collection)).json()).find((entry: { id: string }) => entry.id === id);
  const result = await page.request.post(collection + "/" + id + "/actions", {
    headers: { "idempotency-key": randomUUID() }, data: { expectedUpdatedAt: latest.updatedAt, action: { type: "recall", from: "all" } },
  });
  expect(result.ok(), await result.text()).toBe(true);
  await expect(gm.button("Save deck")).toBeDisabled();
  await expect(gm.dialog.getByLabel("Deck name")).toHaveValue(name + " draft");
  await gm.button("Cancel").click();
  await gm.button("Edit deck").click();
  await expect(gm.dialog.getByText("Draft restored from this device.")).toBeVisible();
  await expect(gm.button("Save deck")).toBeDisabled();
  await expect(gm.button("Delete deck")).toBeDisabled();
  const exporting = page.waitForEvent("download");
  await gm.button("Download draft JSON").click();
  expect(JSON.parse(await readFile(await (await exporting).path(), "utf8"))).toEqual({
    name: name + " draft", back: "jade", visibility: "gm_only", allowPlayerDraw: true,
    contents: { kind: "custom", cards: [{ name: "The Compass", symbol: "star", copies: 2, text: "Choose the road that leads home." }] },
  });
  await gm.button("Discard draft").click();
  await gm.button("Edit deck").click();
  await expect(gm.dialog.getByLabel("Deck name")).toHaveValue(name);
  await expect(gm.dialog.getByLabel("Deck visibility")).toBeEnabled();
  await gm.dialog.getByLabel("Deck visibility").selectOption("public");
  await gm.dialog.getByLabel("Players can draw their own cards").uncheck();
  await gm.button("Add card").click();
  await gm.dialog.getByLabel("Card name").fill("The Gate");
  await gm.dialog.getByLabel("Symbol").selectOption("key");
  await gm.button("Save deck").click();
  await expect(gm.dialog.getByText("3 / 3 left")).toBeVisible();
  await gm.dialog.getByLabel("Cards to draw").selectOption("3");
  await gm.button("Draw").click();
  await expect(gm.hand).toHaveCount(3);
  await gm.button("The Gate").click();
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(gm.button("Play face up")).toBeVisible();
  await checkWidth(gm.dialog);
  await capture(page, info, "custom-card-phone");
  await gm.button("Discard privately").click();
  await expect(gm.hand).toHaveCount(2);
  await gm.remove();
  await gm.button("Close card decks").click();
  await expect(page.getByLabel("Chat messages")).not.toContainText(name);
});
