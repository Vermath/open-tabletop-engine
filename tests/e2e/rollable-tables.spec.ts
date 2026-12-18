import { randomUUID } from "node:crypto";
import { expect, test, type Page, type Route } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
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
    await bar.getByRole("button", { name: "Slot 1: Assign" }).click();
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
    await page.route(resourceUrl, (route) => changeBefore(route, name + " concurrent edit"), { times: 1 });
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
    await page.route(resourceUrl, (route) => changeBefore(route, name + " concurrent delete"), { times: 1 });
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
    await page.route("**/rollable-tables/" + table.id + "/draw", async route => {
      const response = await route.fetch();
      message = await response.json();
      await delayed;
      await route.fulfill({ response });
    }, { times: 1 });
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
