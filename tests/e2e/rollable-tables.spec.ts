import { randomUUID } from "node:crypto";
import { expect, test, type Page, type Route } from "@playwright/test";
import { editHotbarSlot } from "./hotbar.js";
import { blockNextDraftRemoval } from "./device-drafts.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { routeOnce } from "./route-once.js";
import { expectEmberTable, tableApi as api, tableSeat } from "./table-seats.js";

async function signIn(page: Page, account: "gm" | "player") {
  await tableSeat(page, account);
  await selectInspectorPanel(page, "Chat");
}

test("GM authors weighted results, controls chat visibility and invalidates a player's saved table slot", async ({ page, browser, baseURL }) => {
  test.setTimeout(100_000);
  const name = "Harbor rumors " + randomUUID().slice(0, 6);
  const playerContext = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  const player = await playerContext.newPage();
  try {
    await signIn(page, "gm");
    await signIn(player, "player");
    const panel = page.locator("details.rollable-tables");
    await panel.locator("summary").click();
    await panel.getByRole("button", { name: "New table" }).click();
    await panel.getByLabel("Table name").fill(name);
    await panel.getByLabel("Category").selectOption("rumor");
    await panel.getByLabel("Result 1", { exact: true }).fill("A ship vanished");
    await panel.getByLabel("Weight 1").fill("4");
    await panel.getByRole("button", { name: "Add result" }).click();
    await panel.getByLabel("Result 2", { exact: true }).fill("A bell rang");
    await panel.getByRole("button", { name: "Save table" }).click();
    const select = panel.getByRole("combobox", { name: "Campaign table" });
    await select.selectOption({ label: name + " · rumor" });
    const tableId = await select.inputValue();
    const snapshotUrl = /\/campaigns\/camp_demo\/snapshot(?:\?|$)/;
    await page.route(snapshotUrl, (route) => route.abort());
    const privateDraw = panel.getByRole("button", { name: "Draw GM only" });
    await privateDraw.click();
    await expect(privateDraw).toBeEnabled();
    await expect(panel.getByRole("alert")).toHaveCount(0);
    await page.unroute(snapshotUrl);
    const result = page.getByLabel("Chat messages").getByText(new RegExp(name));
    await expect(result).toHaveCount(1);
    await expect(player.locator("details.rollable-tables option", { hasText: name })).toHaveCount(0);
    await expect(player.getByLabel("Chat messages").getByText(new RegExp(name))).toHaveCount(0);

    await panel.getByRole("button", { name: "Edit table" }).click();
    await panel.getByLabel("Table visibility").selectOption("public");
    await panel.getByRole("button", { name: "Save table" }).click();
    await expect(player.locator("details.rollable-tables")).toBeVisible();
    const bar = player.getByRole("group", { name: "Personal action hotbar" });
    await editHotbarSlot(player, 1);
    const editor = player.getByRole("dialog", { name: "Edit hotbar" });
    await editor.getByRole("combobox", { name: "Shortcut type" }).selectOption("table");
    await editor.getByRole("combobox", { name: "Rollable table" }).selectOption(tableId);
    await editor.getByRole("button", { name: "Pin to slot 1" }).click();
    await player.reload();
    await expectEmberTable(player);
    await selectInspectorPanel(player, "Chat");
    const slot = bar.getByRole("button", { name: "Slot 1: " + name + " (Public)" });
    await expect(slot).toBeEnabled();
    await player.keyboard.press("1");
    await expect(player.getByLabel("Chat messages").getByText(new RegExp(name))).toHaveCount(1);
    await expect(result).toHaveCount(2);
    await panel.getByRole("button", { name: "Edit table" }).click();
    // Commit another GM's update immediately before the reviewed action reaches
    // the API. Both edit and delete must recover from the real stale-write response.
    const changeBefore = async (route: Route, nextName: string) => {
      const headers = { "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() };
      const response = await page.request.get(api + "/campaigns/camp_demo/rollable-tables", { headers });
      const latest = (await response.json()).find((item: { id: string }) => item.id === tableId);
      const edited = await page.request.patch(route.request().url().split("?")[0]!, { headers, data: { name: nextName, expectedUpdatedAt: latest.updatedAt } });
      expect(edited.ok(), await edited.text()).toBe(true);
      await route.continue();
    };
    const resourceUrl = "**/rollable-tables/" + tableId + "*";
    await routeOnce(page, resourceUrl, (route) => changeBefore(route, name + " concurrent edit"));
    await panel.getByLabel("Table name").fill(name + " draft");
    await panel.getByRole("button", { name: "Save table" }).click();
    await expect(panel.getByRole("button", { name: "Save table" })).toBeDisabled();
    await expect(panel.getByLabel("Table name")).toHaveValue(name + " draft");
    await panel.getByRole("button", { name: "Load latest table" }).click();
    await expect(panel.getByLabel("Table name")).toHaveValue(name + " concurrent edit");
    await panel.getByLabel("Table name").fill(name + " updated");
    await panel.getByRole("button", { name: "Save table" }).click();
    await expect(bar.getByRole("button", { name: "Slot 1: " + name + " updated (Public)" })).toBeEnabled();
    await panel.getByRole("button", { name: "Delete table" }).click();
    await routeOnce(page, resourceUrl, (route) => changeBefore(route, name + " concurrent delete"));
    await panel.getByRole("button", { name: "Confirm delete" }).click();
    await expect(panel.getByRole("button", { name: "Confirm delete" })).toBeDisabled();
    await panel.getByRole("button", { name: "Review latest deletion" }).click();
    await expect(panel.getByText("Delete " + name + " concurrent delete? Previous draws stay in chat.")).toBeVisible();
    await panel.getByRole("button", { name: "Confirm delete" }).click();
    await expect(bar.getByRole("button", { name: "Slot 1: Unavailable" })).toBeDisabled();
    await expect(result).toHaveCount(2);
  } finally {
    await playerContext.close();
  }
});

test("a delayed draw response cannot restore a message the GM deleted", async ({ page, request }) => {
  const headers = () => ({ "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() });
  const name = "Lost expedition " + randomUUID().slice(0, 6);
  const collection = api + "/campaigns/camp_demo/rollable-tables";
  const created = await request.post(collection, {
    headers: headers(), data: { name, visibility: "public", category: "rumor", entries: [{ text: "A map", weight: 1 }] },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const table = await created.json();
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  try {
    await signIn(page, "player");
    const panel = page.locator("details.rollable-tables");
    await panel.locator("summary").click();
    await panel.getByRole("combobox", { name: "Campaign table" }).selectOption(table.id);
    const draw = panel.getByRole("button", { name: "Draw to chat" });
    const result = page.getByLabel("Chat messages").getByText(new RegExp(name));
    let message: { id: string; updatedAt: string } | undefined;
    await routeOnce(page, "**/rollable-tables/" + table.id + "/draw", async route => {
      const response = await route.fetch();
      message = await response.json();
      await delayed;
      await route.fulfill({ response });
    });
    await draw.click();
    await expect(draw).toBeDisabled();
    await expect(result).toHaveCount(1);
    await expect.poll(() => message?.id).toBeTruthy();

    // Both the creation and deletion arrive over the live connection before
    // the player receives the original successful HTTP response.
    const removed = await request.delete(api + "/chat/messages/" + message!.id, {
      headers: headers(), params: { expectedUpdatedAt: message!.updatedAt },
    });
    expect(removed.ok(), await removed.text()).toBe(true);
    await expect(result).toHaveCount(0);
    release();
    await expect(draw).toBeEnabled();
    await expect(panel.getByRole("alert")).toHaveCount(0);
    await expect(result).toHaveCount(0);
  } finally {
    release();
    const deleted = await request.delete(collection + "/" + table.id, {
      headers: headers(), params: { expectedUpdatedAt: table.updatedAt },
    });
    expect(deleted.ok(), await deleted.text()).toBe(true);
  }
});

test("a private table draft stays with its original campaign", async ({ page, request }) => {
  const gm = { "x-user-id": "usr_demo_gm" };
  const headers = () => ({ ...gm, "idempotency-key": randomUUID() });
  const name = "Table draft destination " + randomUUID().slice(0, 6);
  const created = await request.post(api + "/campaigns", { headers: headers(), data: { name } });
  expect(created.ok(), await created.text()).toBe(true);
  const campaign = await created.json();
  const url = api + "/campaigns/" + campaign.id;
  try {
    await signIn(page, "gm");
    const panel = page.locator("details.rollable-tables");
    await panel.locator("summary").click();
    await panel.getByRole("button", { name: "New table" }).click();
    await panel.getByLabel("Table name").fill("Secret from the first campaign");
    await panel.getByLabel("Result 1", { exact: true }).fill("Hidden encounter");
    await page.locator("details.campaign-switcher > summary").click();
    await page.getByRole("navigation", { name: "Campaigns" }).getByRole("button", { name, exact: true }).click();
    await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText(name);
    await selectInspectorPanel(page, "Chat");
    await expect(panel.getByRole("button", { name: "Save table" })).toHaveCount(0);
    await panel.locator("summary").click();
    await panel.getByRole("button", { name: "New table" }).click();
    await expect(panel.getByLabel("Table name")).toHaveValue("");
    await expect(panel.getByLabel("Result 1", { exact: true })).toHaveValue("");
    const received = await request.get(url + "/rollable-tables", { headers: gm });
    expect(await received.json()).toEqual([]);
  } finally {
    const current = await (await request.get(url, { headers: gm })).json();
    const removed = await request.delete(url, { headers: headers(), params: { expectedUpdatedAt: current.updatedAt } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
});

test("a weighted ticket stays in chat while its linked clue follows the journal audience and table revision", async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const marker = randomUUID().slice(0, 8);
  const name = "Night watch " + marker;
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  const title = "The missing captain " + marker;
  const body = "Meet me beneath the clock. " + marker;
  const panel = page.locator("details.rollable-tables");
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const result = (seat: Page) => seat.locator(".rollable-chat-result").filter({ hasText: name });
  const clue = (seat: Page) => result(seat).getByText("Journal · " + title, { exact: true });
  const peer = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  const player = await peer.newPage();
  const headers = () => ({ "idempotency-key": randomUUID() });
  const campaign = api + "/campaigns/camp_demo";
  let journal: { id: string; updatedAt: string } | undefined;
  let tableId: string | undefined;
  async function share(visibility: "gm_only" | "public") {
    const changed = await page.request.patch(api + "/journal/" + journal!.id, {
      headers: headers(), data: { visibility, expectedUpdatedAt: journal!.updatedAt },
    });
    expect(changed.ok(), await changed.text()).toBe(true);
    journal = await changed.json();
  }

  try {
    await signIn(page, "gm");
    const created = await page.request.post(campaign + "/journal", { headers: headers(), data: { title, body, visibility: "gm_only" } });
    expect(created.ok(), await created.text()).toBe(true);
    journal = await created.json();
    await signIn(player, "player");
    await panel.locator("summary").first().click();
    await button("New table").click();
    await panel.getByLabel("Table name").fill(name);
    await panel.getByLabel("Table visibility").selectOption("public");
    await panel.getByLabel("Category").selectOption("rumor");
    await panel.getByLabel("Result 1", { exact: true }).fill("A sealed letter");
    await panel.getByLabel("Weight 1").fill("20");
    await button("Link result 1").click();
    await panel.getByRole("searchbox", { name: "Find a record for result 1" }).fill(title);
    await panel.getByRole("combobox", { name: "Record for result 1" }).selectOption({ label: "Journal · " + title });
    await expect(button("Change link for result 1")).toBeVisible();
    // The table edit starts a full read. Let the draw reach both seats while
    // the GM's copy of that earlier read is still in transit.
    let captured = false;
    const snapshot = (url: URL) => url.pathname === "/api/v1/campaigns/camp_demo/snapshot";
    await page.route(snapshot, async route => {
      const response = await route.fetch();
      await expect(response).toBeOK();
      const data = await response.json() as { rollableTables: { name: string }[] };
      if (!captured && data.rollableTables.some(table => table.name === name)) {
        captured = true;
        await delayed;
      }
      await route.fulfill({ response });
    });
    await button("Save table").click();
    const select = panel.getByRole("combobox", { name: "Campaign table" });
    await select.selectOption({ label: name + " · rumor" });
    tableId = await select.inputValue();
    await expect.poll(() => captured).toBe(true);
    await button("Draw to chat").click();
    for (const seat of [page, player]) {
      await result(seat).getByText("Draw details", { exact: true }).click();
      await expect(result(seat).locator("strong")).toHaveText(/^d20 → ([1-9]|1[0-9]|20)$/);
    }
    const ticket = await result(page).locator("strong").innerText();
    await expect(button("Draw to chat")).toBeEnabled();
    const returned = page.waitForResponse(response => snapshot(new URL(response.url())));
    release();
    await (await returned).finished();
    await expect(result(player).locator("strong")).toHaveText(ticket);
    await expect(result(player).locator(".table-draw-record")).toHaveCount(0);
    await clue(page).click();
    await expect(result(page)).toContainText(body);

    await share("public");
    await clue(player).click();
    await expect(result(player)).toContainText(body);
    await share("gm_only");
    await expect(clue(player)).toHaveCount(0);
    await expect(result(player)).not.toContainText(body);
    await expect(result(page)).toContainText(body);

    // An older ticket can't follow the same row into a newer table.
    await button("Edit table").click();
    await panel.getByLabel("Result 1", { exact: true }).fill("A second letter");
    await button("Save table").click();
    await expect(clue(page)).toHaveCount(0);
    for (const seat of [page, player]) {
      await expect(result(seat)).toContainText("A sealed letter");
      await expect(result(seat).locator("strong")).toHaveText(ticket);
    }
  } finally {
    release();
    await peer.close();
    if (tableId) {
      const collection = campaign + "/rollable-tables";
      const current = (await (await page.request.get(collection)).json()).find((table: { id: string }) => table.id === tableId);
      if (current) {
        const deleted = await page.request.delete(collection + "/" + tableId, { headers: headers(), params: { expectedUpdatedAt: current.updatedAt } });
        expect(deleted.ok(), await deleted.text()).toBe(true);
      }
    }
    if (journal) {
      const deleted = await page.request.delete(api + "/journal/" + journal.id, { headers: headers(), params: { expectedUpdatedAt: journal.updatedAt } });
      expect(deleted.ok(), await deleted.text()).toBe(true);
    }
  }
});

test("an unfinished table edit stays on this device and never replaces another GM's revision", async ({ page, request }) => {
  test.setTimeout(80_000);
  const headers = () => ({ "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() });
  const url = api + "/campaigns/camp_demo/rollable-tables";
  const name = "Sundries " + randomUUID().slice(0, 6);
  const created = await request.post(url, {
    headers: headers(), data: { name, category: "loot", visibility: "gm_only", entries: [{ text: "Coins", weight: 1 }] },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const { id, updatedAt } = await created.json();
  const current = async () => (await (await request.get(url, { headers: headers() })).json()).find((row: { id: string }) => row.id === id);
  const panel = page.locator("details.rollable-tables");
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const result = panel.getByLabel("Result 1", { exact: true });
  async function edit() {
    await expectEmberTable(page);
    await selectInspectorPanel(page, "Chat");
    if (!await panel.evaluate((el) => el.hasAttribute("open"))) await panel.locator(":scope > summary").click();
    await panel.getByRole("combobox", { name: "Campaign table" }).selectOption(id);
    await button("Edit table").click();
  }
  try {
    await tableSeat(page, "gm");
    await edit();
    await result.fill("A tarnished crown");
    await expect(panel.getByText("Draft saved on this device.")).toBeVisible();
    await page.reload();
    await edit();
    await expect(result).toHaveValue("A tarnished crown");
    await expect(panel.getByText("Draft restored from this device.")).toBeVisible();
    expect((await current()).entries).toEqual([{ text: "Coins", weight: 1 }]);
    await button("Close table").click();
    await button("Delete table").click();
    await button("Confirm delete").click();
    await expect(panel.getByRole("alert")).toContainText("This device has a draft");
    expect((await current()).updatedAt).toBe(updatedAt);
    const renamed = await request.patch(url + "/" + id, { headers: headers(), data: { name: name + " revised", expectedUpdatedAt: updatedAt } });
    expect(renamed.ok(), await renamed.text()).toBe(true);
    await page.reload();
    await edit();
    await expect(result).toHaveValue("A tarnished crown");
    await expect(button("Save table")).toBeDisabled();
    await result.fill("An old coin");
    await expect(button("Save table")).toBeDisabled();
    // A blocked local erase must not replace the writing in the open editor.
    await blockNextDraftRemoval(page, "table", id);
    await button("Load latest table").click();
    await expect(panel.getByRole("alert")).toContainText("Couldn’t remove the draft from this device");
    await expect(result).toHaveValue("An old coin");
    await button("Load latest table").click();
    await expect(panel.getByLabel("Table name")).toHaveValue(name + " revised");
    await expect(result).toHaveValue("Coins");
    await result.fill("A silver coin");
    await button("Save table").click();
    await expect(button("Edit table")).toBeVisible();
    expect((await current()).entries).toEqual([{ text: "A silver coin", weight: 1 }]);
    await button("Edit table").click();
    await expect(result).toHaveValue("A silver coin");
    await expect(button("Discard draft")).toHaveCount(0);
  } finally {
    const latest = await current();
    if (latest) {
      const removed = await request.delete(url + "/" + id, { headers: headers(), params: { expectedUpdatedAt: latest.updatedAt } });
      expect(removed.ok(), await removed.text()).toBe(true);
    }
  }
});
