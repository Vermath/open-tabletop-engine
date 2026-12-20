import { randomUUID } from "node:crypto";
import { test, expect, type APIResponse, type Page } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectEmberTable, tableApi, tableSeat } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const records = campaign + "/world-records";
const relations = campaign + "/world-relations";
const headers = () => ({ "idempotency-key": randomUUID() });

async function checked(response: APIResponse) {
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

async function openAtlas(page: Page) {
  await expectEmberTable(page);
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await selectInspectorPanel(page, "Worlds");
  const atlas = page.getByRole("region", { name: "World Atlas" });
  await atlas.getByRole("group", { name: "Filter prep scenes by world" }).getByRole("button", { name: /^All\b/ }).click();
}

test("World Atlas recovers private records and connections on this device without overwriting another GM", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const peer = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  const player = await peer.newPage();
  const id = randomUUID().slice(0, 8);
  const name = "Hidden contact " + id;
  const other = "Observatory " + id;
  const note = "The password is hidden in a telescope " + id;
  const graph = page.getByRole("region", { name: "Typed world graph" });
  const form = (name: string) => graph.getByRole("form", { name, exact: true });
  const create = form("New world record");
  const edit = form("Edit world record " + name);
  const connect = form("New world relation");
  const createdIds = new Set<string>();
  try {
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    await openAtlas(page);
    await graph.getByText("Add graph record", { exact: true }).click();
    await create.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await create.getByRole("textbox", { name: "Description", exact: true }).fill("Secret constellation");
    await expect(create).toContainText("Draft saved on this device");
    expect(JSON.stringify(await checked(await page.request.get(records)))).not.toContain(name);
    await page.reload();
    await openAtlas(page);
    await expect(create).toContainText("Draft restored from this device");
    await expect(create.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(name);
    await expect(create.getByRole("textbox", { name: "Description", exact: true })).toHaveValue("Secret constellation");
    await expect(create.getByRole("combobox", { name: "Visibility", exact: true })).toHaveValue("gm_only");

    const saved = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/camp_demo/world-records"));
    await create.getByRole("button", { name: "Create record" }).click();
    const recordResponse = await saved;
    expect(recordResponse.ok(), await recordResponse.text()).toBe(true);
    const secret = await recordResponse.json();
    createdIds.add(secret.id);
    await edit.getByRole("textbox", { name: "Description", exact: true }).fill("Still drafting");
    await checked(await page.request.patch(tableApi + "/world-records/" + secret.id, {
      headers: headers(), data: { expectedUpdatedAt: secret.updatedAt, description: "The current version" },
    }));
    const current = await checked(await page.request.get(campaign));
    const destination = await checked(await page.request.post(records, {
      headers: headers(), data: { expectedCampaignUpdatedAt: current.updatedAt, name: other, kind: "location", visibility: "public" },
    }));
    createdIds.add(destination.id);
    await page.reload();
    await openAtlas(page);
    await graph.getByRole("button").filter({ hasText: name }).click();
    await expect(edit.getByRole("textbox", { name: "Description", exact: true })).toHaveValue("Still drafting");
    await expect(edit.getByRole("button", { name: "Save record" })).toBeDisabled();
    await edit.getByRole("button", { name: "Discard draft and load latest" }).click();
    await expect(edit.getByRole("textbox", { name: "Description", exact: true })).toHaveValue("The current version");

    await graph.getByText("Connect records", { exact: true }).click();
    await connect.getByRole("combobox", { name: "From", exact: true }).selectOption(secret.id);
    await connect.getByRole("combobox", { name: "To", exact: true }).selectOption(destination.id);
    await connect.getByRole("textbox", { name: "Notes", exact: true }).fill(note);
    await selectInspectorPanel(page, "Journal");
    await selectInspectorPanel(page, "Worlds");
    await expect(connect).toContainText("Draft restored from this device");
    await expect(connect.getByRole("textbox", { name: "Notes", exact: true })).toHaveValue(note);
    await expect(connect.getByRole("combobox", { name: "From", exact: true })).toHaveValue(secret.id);
    await expect(connect.getByRole("combobox", { name: "To", exact: true })).toHaveValue(destination.id);
    expect(JSON.stringify(await checked(await page.request.get(relations)))).not.toContain(note);
    await connect.getByRole("button", { name: "Create relation" }).click();
    await expect(form("Edit selected world relation").getByRole("textbox", { name: "Notes", exact: true })).toHaveValue(note);
    expect(JSON.stringify(await checked(await player.request.get(records)))).not.toContain(name);
    expect(JSON.stringify(await checked(await player.request.get(relations)))).not.toContain(note);
  } finally {
    await peer.close();
    if (createdIds.size) {
      const current = await checked(await page.request.get(records)) as Array<{ id: string; updatedAt: string }>;
      for (const record of current.filter((item) => createdIds.has(item.id))) {
        await page.request.delete(tableApi + "/world-records/" + record.id + "?expectedUpdatedAt=" + encodeURIComponent(record.updatedAt), { headers: headers() });
      }
    }
  }
});
