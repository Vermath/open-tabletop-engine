import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectEmberTable, tableApi, tableRoute, tableSeat } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const headers = () => ({ "idempotency-key": randomUUID() });

interface Receipt {
  id: string;
  updatedAt: string;
  payload: Record<string, unknown>;
  key?: string;
  replayed?: string;
}

/** Commit a real request on the server but lose its first browser response. */
async function loseFirstReply(page: Page, collection: string) {
  const receipts: Receipt[] = [];
  await page.route(tableRoute(campaign + "/" + collection), async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const response = await route.fetch();
    const { id, updatedAt } = await response.json();
    receipts.push({ id, updatedAt, payload: request.postDataJSON(), key: request.headers()["idempotency-key"],
      replayed: response.headers()["idempotency-replayed"] });
    if (receipts.length === 1 && response.ok()) return route.abort("failed");
    return route.fulfill({ response });
  });
  return receipts;
}

function expectRetry(receipts: Receipt[]) {
  expect(receipts).toHaveLength(2);
  const initial = receipts[0]!;
  expect(initial.key).toBeTruthy();
  expect(initial.payload).not.toHaveProperty("pendingCampaignRevision");
  expect(receipts[1]).toEqual({ ...initial, replayed: "true" });
}

async function open(page: Page, name: "Handouts" | "Worlds") {
  await expectEmberTable(page);
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await selectInspectorPanel(page, name);
}

test("lost create responses recover after reload without duplicating handouts or reviving deleted worlds", async ({ page }) => {
  test.setTimeout(190_000);
  const suffix = randomUUID().slice(0, 8);
  const title = "Lost invitation " + suffix;
  const name = "The veiled coast " + suffix;
  const handouts = await loseFirstReply(page, "handouts");
  const worlds = await loseFirstReply(page, "worlds");
  const library = page.getByRole("region", { name: "Handout Library" });
  const compose = library.getByRole("button", { name: "Create handout" });
  const form = library.getByRole("form", { name: "Create handout" });
  const atlas = page.getByRole("region", { name: "World Atlas" });
  try {
    await tableSeat(page, "gm");
    await open(page, "Handouts");
    await compose.click();
    await form.getByLabel("Handout title").fill(title);
    await form.getByLabel("Handout visibility").selectOption("gm_only");
    await form.getByRole("button", { name: "Share handout" }).click();
    await expect(form).toContainText("Save unconfirmed");
    const letter = handouts[0]!;
    const edited = await page.request.patch(tableApi + "/handouts/" + letter.id, {
      headers: headers(), data: { expectedUpdatedAt: letter.updatedAt, title: title + " revised" },
    });
    expect(edited.ok(), await edited.text()).toBe(true);
    await page.reload();
    await open(page, "Handouts");
    await compose.click();
    await expect(form.getByLabel("Handout title")).toHaveValue(title);
    await expect(form.getByLabel("Handout title")).toBeDisabled();
    expect(handouts).toHaveLength(1);
    await form.getByRole("button", { name: "Retry handout save" }).click();
    await expect(form).toBeHidden();
    expectRetry(handouts);
    const rows = library.getByRole("listitem").filter({ hasText: title });
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(title + " revised");

    await selectInspectorPanel(page, "Worlds");
    // An empty atlas opens this drawer by default. Wait for the lazy panel
    // and its world list before deciding whether to expand it.
    const drawer = atlas.locator("details.atlas-create-world");
    const addWorld = drawer.getByText("Add a world", { exact: true });
    await expect(addWorld).toBeVisible({ timeout: 20_000 });
    await expect(atlas.getByText("Loading worlds…", { exact: true })).toHaveCount(0);
    if (await drawer.getAttribute("open") === null) await addWorld.click();
    const field = drawer.getByRole("textbox", { name: "New world name", exact: true });
    await field.fill(name);
    await atlas.getByRole("button", { name: "Create world" }).click();
    await expect(atlas).toContainText("Save unconfirmed");
    const world = worlds[0]!;
    const deleted = await page.request.delete(tableApi + "/worlds/" + world.id + "?expectedUpdatedAt=" + encodeURIComponent(world.updatedAt), { headers: headers() });
    expect(deleted.ok(), await deleted.text()).toBe(true);
    await page.reload();
    await open(page, "Worlds");
    await expect(field).toHaveValue(name);
    await expect(field).toBeDisabled();
    expect(worlds).toHaveLength(1);
    const retry = atlas.getByRole("button", { name: "Retry world save" });
    await retry.click();
    await expect(retry).toBeHidden();
    expectRetry(worlds);
    await expect(atlas.getByRole("button").filter({ hasText: name })).toHaveCount(0);
    expect(await (await page.request.get(campaign + "/worlds")).text()).not.toContain(name);
  } finally {
    for (const collection of ["worlds", "handouts"]) {
      const result = await page.request.get(campaign + "/" + collection);
      if (!result.ok()) continue;
      const ids = new Set((collection === "worlds" ? worlds : handouts).map((row) => row.id));
      for (const row of await result.json()) {
        if (!ids.has(row.id)) continue;
        await page.request.delete(tableApi + "/" + collection + "/" + row.id + "?expectedUpdatedAt=" + encodeURIComponent(row.updatedAt), { headers: headers() });
      }
    }
  }
});
