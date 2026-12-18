import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectEmberTable, tableApi, tableSeat } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const mutation = () => ({ "idempotency-key": randomUUID() });

test("local collection choices resume safely, block a changed audience and clear across open tabs", async ({ page, context }) => {
  test.setTimeout(110_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await tableSeat(page, "gm");
  const label = "Tide chart " + randomUUID().slice(0, 6);
  const created = new Map<string, string>();
  async function create(kind: "card-decks" | "rollable-tables", visibility: "public" | "gm_only") {
    const name = label + " " + visibility;
    const input = kind === "card-decks" ? { name, visibility, allowPlayerDraw: false, back: "indigo", contents: { kind: "standard", jokers: false } }
      : { name, visibility, category: "loot", entries: [{ text: "Tide mark", weight: 1 }, { text: "Sea cave", weight: 2 }] };
    const collection = campaign + "/" + kind;
    const response = await page.request.post(collection, { data: input, headers: mutation() });
    expect(response.ok(), await response.text()).toBe(true);
    const row = await response.json() as { id: string; updatedAt: string };
    const url = collection + "/" + row.id;
    created.set(url, row.updatedAt);
    return { ...row, url };
  }
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const tables = page.locator("details.rollable-tables");
  const toggle = tables.locator("summary");
  const primary = tables.getByRole("combobox", { name: "Campaign table" });
  const second = tables.getByLabel("Second table");
  const decks = page.getByRole("combobox", { name: "Campaign deck" });
  const settings = () => page.evaluate(() => Object.entries(localStorage)
    .filter(([key]) => key.startsWith("otte:preference:chat-controls:"))
    .map(([, value]) => value).join("\n"));
  const actions: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && /\/(?:draw|actions|dice\/roll|chat\/messages)$/.test(request.url())) actions.push(request.url());
  });

  try {
    const spare = await create("card-decks", "public");
    const saved = await create("card-decks", "gm_only");
    const open = await create("rollable-tables", "public");
    const secret = await create("rollable-tables", "gm_only");
    await selectInspectorPanel(page, "Chat");
    await button("Hide dice").click();
    await button("Card decks").click();
    await decks.selectOption(spare.id);
    await decks.selectOption(saved.id);
    await button("Close card decks").click();
    await toggle.click();
    await primary.selectOption(open.id);
    await button("Mix").click();
    await second.selectOption(secret.id);
    await expect(button("Draw to chat")).toHaveCount(0);
    await expect(button("Draw GM only")).toBeEnabled();
    const storage = await settings();
    for (const id of [saved.id, open.id, secret.id]) expect(storage).toContain(id);
    expect(storage).not.toMatch(/Tide chart|Tide mark|Sea cave|hand|recipient|contents|answers/i);
    await page.reload();
    await expectEmberTable(page);
    await selectInspectorPanel(page, "Chat");
    await expect(button("Show dice")).toBeVisible();
    await button("Card decks").click();
    await expect(decks).toHaveValue(saved.id);
    await button("Close card decks").click();
    await toggle.click();
    await expect(primary).toHaveValue(open.id);
    await expect(second).toHaveValue(secret.id);
    await expect(button("Draw to chat")).toHaveCount(0);

    const changed = await page.request.patch(secret.url, {
      headers: mutation(), data: { visibility: "public", expectedUpdatedAt: secret.updatedAt },
    });
    expect(changed.ok(), await changed.text()).toBe(true);
    created.set(secret.url, (await changed.json()).updatedAt);
    await expect(tables).toContainText("Choose again before drawing");
    await expect(button("Draw to chat")).toHaveCount(0);
    await expect(button("Draw GM only")).toBeDisabled();
    await second.selectOption(secret.id);
    await expect(button("Draw to chat")).toBeEnabled();

    const account = await context.newPage();
    await account.goto("/");
    await expectEmberTable(account);
    await account.getByRole("button", { name: "Account", exact: true }).click();
    const device = account.locator("#device-storage");
    await device.locator("summary").click();
    await device.getByRole("button", { name: "Clear View and play settings", exact: true }).click();
    await device.getByRole("button", { name: "Clear from device", exact: true }).click();
    await expect(device.getByRole("status")).toContainText("settings cleared");
    await account.close();
    await expect(primary).toHaveValue("");
    await expect(button("Draw to chat")).toHaveCount(0);
    await toggle.click();
    await expect(button("Hide dice")).toBeVisible();
    expect(await settings()).toBe("");
    expect(actions).toEqual([]);
  } finally {
    for (const [url, expectedUpdatedAt] of created) {
      await page.request.delete(url, { headers: mutation(), params: { expectedUpdatedAt } });
    }
  }
});
