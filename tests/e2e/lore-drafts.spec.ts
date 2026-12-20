import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectEmberTable, tableApi, tableSeat } from "./table-seats.js";

test("an older journal or handout needs private device review, and stale notes cannot overwrite a revision", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const other = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  const player = await other.newPage();
  const title = "Recovered gate " + randomUUID().slice(0, 8);
  const collection = tableApi + "/campaigns/camp_demo/journal";
  const key = () => ({ "idempotency-key": randomUUID() });
  let created: { id: string; updatedAt: string } | undefined;
  try {
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    await page.evaluate((title) => {
      const store = (key: string, value: object) => localStorage.setItem(key, JSON.stringify({
        version: 1, savedAt: new Date().toISOString(), value,
      }));
      const draft = { title, body: "The tunnel behind the library", tags: "clue", visibility: "public",
        visibleToUserIds: [], visibleToActorIds: [] };
      store("otte:draft:journal-create:v1:camp_demo:usr_demo_gm", { ...draft, kind: "entry", links: [] });
      store("otte:draft:handout:v1:camp_demo:usr_demo_gm:new", { ...draft, assetIds: [], worldId: "" });
    }, title);
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await selectInspectorPanel(page, "Journal");
    const recover = async () => {
      await page.getByText("Review an older device draft", { exact: true }).click();
      await page.getByRole("button", { name: "Recover for review", exact: true }).click();
    };
    const journalTitle = page.getByLabel("Journal title", { exact: true });
    await expect(journalTitle).toHaveValue("");
    await recover();
    await expect(journalTitle).toHaveValue(title);
    await expect(page.getByLabel("Journal visibility", { exact: true })).toHaveValue("gm_only");
    await page.reload();
    await expectEmberTable(page);
    await selectInspectorPanel(page, "Journal");
    await expect(journalTitle).toHaveValue(title);
    expect(await page.evaluate(() => localStorage.getItem("otte:draft:journal-create:v1:camp_demo:usr_demo_gm"))).toBeNull();
    const pending = await page.request.get(collection);
    expect(pending.ok()).toBe(true);
    expect(await pending.text()).not.toContain(title);

    const response = page.waitForResponse((result) => result.request().method() === "POST" && result.url().endsWith("/campaigns/camp_demo/journal"));
    await page.getByRole("button", { name: "Create entry", exact: true }).click();
    const saved = await response;
    expect(saved.ok()).toBe(true);
    const entry = await saved.json() as { id: string; updatedAt: string };
    created = entry;
    const article = page.getByRole("article", { name: "Journal entry " + title });
    await article.getByRole("button", { name: "Edit", exact: true }).click();
    const edit = article.getByRole("form", { name: "Edit journal " + title });
    await edit.getByLabel("Edit journal body").fill("Still working here");
    await edit.getByRole("button", { name: "Close and keep draft" }).click();
    const change = await page.request.patch(tableApi + "/journal/" + entry.id, {
      headers: key(), data: { body: "The current version", expectedUpdatedAt: entry.updatedAt },
    });
    expect(change.ok(), await change.text()).toBe(true);
    created = await change.json();
    await page.reload();
    await expectEmberTable(page);
    await selectInspectorPanel(page, "Journal");
    await article.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(edit.getByLabel("Edit journal body")).toHaveValue("Still working here");
    await expect(edit.getByRole("button", { name: "Save changes" })).toBeDisabled();
    await edit.getByRole("button", { name: "Discard draft and load latest" }).click();
    await expect(edit.getByLabel("Edit journal body")).toHaveValue("The current version");
    const visible = await player.request.get(collection);
    expect(visible.ok()).toBe(true);
    expect(await visible.text()).not.toContain(title);

    await selectInspectorPanel(page, "Handouts");
    const library = page.getByRole("region", { name: "Handout Library" });
    const compose = library.getByRole("button", { name: "Create handout" });
    const form = library.getByRole("form", { name: "Create handout" });
    await compose.click();
    await expect(form.getByLabel("Handout title")).toHaveValue("");
    await recover();
    await expect(form.getByLabel("Handout title")).toHaveValue(title);
    await expect(form.getByLabel("Handout visibility")).toHaveValue("gm_only");
    await form.getByRole("button", { name: "Close and keep draft" }).click();
    await compose.click();
    await expect(form.getByLabel("Handout title")).toHaveValue(title);
    const audience = form.getByLabel("Handout visibility");
    await audience.selectOption("specific_players");
    await form.getByRole("checkbox", { name: "Demo Player" }).check();
    await audience.selectOption("gm_only");
    await audience.selectOption("specific_players");
    await expect(form.getByRole("checkbox", { name: "Demo Player" })).not.toBeChecked();
    await expect(form.getByRole("button", { name: "Share handout" })).toBeDisabled();
    await form.getByRole("button", { name: "Discard draft", exact: true }).click();
    await compose.click();
    await expect(form.getByLabel("Handout title")).toHaveValue("");
    await expect(form.getByText("Review an older device draft")).toHaveCount(0);
  } finally {
    if (created) await page.request.delete(tableApi + "/journal/" + created.id + "?expectedUpdatedAt=" + encodeURIComponent(created.updatedAt), { headers: key() });
    await other.close();
  }
});
