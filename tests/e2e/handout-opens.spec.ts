import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectEmberTable, tableApi, tableSeat } from "./table-seats.js";

async function catchUp(page: Page) {
  await page.getByRole("button", { name: "Table tools", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Table tools" });
  const panel = dialog.getByRole("region", { name: "Catch up" });
  const toggle = dialog.getByRole("button", { name: "Catch up", exact: true });
  await expect(panel.or(toggle)).toBeVisible();
  if (!await panel.isVisible()) await toggle.click();
  return panel;
}

test("a player opens a private handout from Catch up, confirms its edition and loses access when hidden", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(140_000);
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: "reduce",
    extraHTTPHeaders: { Origin: baseURL! } });
  const player = await phone.newPage();
  const campaign = tableApi + "/campaigns/camp_demo";
  const headers = () => ({ "idempotency-key": randomUUID() });
  const title = "Aster’s invitation " + randomUUID().slice(0, 8);
  const body = "اللقاء عند المرسى · Cafe\u0301\n\nMeet the ferryman";
  const library = player.getByRole("region", { name: "Handout Library" });
  const manager = page.getByRole("region", { name: "Handout Library" });
  const extra: string[] = [];
  const acknowledgements: string[] = [];
  player.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET" && path.endsWith("/campaigns/camp_demo/handouts")) extra.push(path);
    if (request.method() === "POST" && /\/handouts\/[^/]+\/read$/.test(path)) acknowledgements.push(path);
  });
  let entry: { id: string; updatedAt: string } | undefined;
  try {
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    const inbox = await catchUp(player);
    await inbox.getByRole("button", { name: "Step away" }).click();
    await expect(inbox).toContainText("Bookmark set");
    await player.reload();
    await expectEmberTable(player);
    const held = await catchUp(player);
    await expect(held.getByRole("button", { name: "Resume live" })).toBeVisible();
    await player.keyboard.press("Escape");
    expect(extra).toEqual([]);

    await selectInspectorPanel(page, "Handouts");
    const created = await page.request.post(campaign + "/handouts", { headers: headers(), data: {
      title, body, visibility: "specific_players", visibleToUserIds: ["usr_demo_player"],
      expectedUpdatedAt: (await (await page.request.get(campaign)).json()).updatedAt,
    } });
    expect(created.ok(), await created.text()).toBe(true);
    const row = await created.json();
    entry = row;
    const url = tableApi + "/handouts/" + row.id;
    const path = "/#/c/camp_demo/live/handout/" + row.id;
    const update = async (changes: object) => {
      const edited = await page.request.patch(url, { headers: headers(), data: { ...changes, expectedUpdatedAt: row.updatedAt } });
      expect(edited.ok(), await edited.text()).toBe(true);
      row.updatedAt = (await edited.json()).updatedAt;
    };
    await manager.getByRole("button").filter({ hasText: title }).click();
    await expect(manager.getByRole("button", { name: "Copy handout link for " + title })).toBeVisible();
    await expect(manager.getByLabel("Handout body", { exact: true })).toHaveValue(body);
    await expect(manager).toContainText("Player opens · 0 of 1");
    await (await catchUp(player)).getByRole("button").filter({ hasText: title }).click();
    await expect(library).toContainText("Meet the ferryman");
    const lookup = library.getByLabel("Search handouts");
    await lookup.fill("CAFÉ");
    await expect(library.getByRole("button").filter({ hasText: title })).toBeVisible();
    await expect(library.locator(".markdown-document p").first()).toHaveCSS("direction", "rtl");
    await expect(library.locator(".markdown-document p").last()).toHaveCSS("direction", "ltr");
    await lookup.clear();
    await expect(player).toHaveURL(new RegExp("/handout/" + row.id + "$"));
    await player.goto(path);
    await expect(library).toContainText("Meet the ferryman");
    expect(acknowledgements).toEqual([]);
    await expect(library).not.toContainText("Player opens");
    await library.getByRole("button", { name: "Mark as read" }).click();
    await expect(manager).toContainText("Player opens · 1 of 1");
    await manager.getByText("Player opens · 1 of 1").click();
    await expect(manager).not.toContainText("No opens recorded yet.");
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await page.screenshot({ path: info.outputPath("handout-opens.png"), animations: "disabled" });
      await player.screenshot({ path: info.outputPath("handout-phone.png"), animations: "disabled" });
    }

    const present = manager.getByText("Show to players", { exact: true });
    const recipients = manager.getByRole("group", { name: "Recipients" });
    const recipient = recipients.getByRole("checkbox", { name: "Demo Player" });
    await present.click();
    await recipient.check();
    await expect(manager.getByRole("button", { name: "Show selected players" })).toBeEnabled();
    const remove = manager.getByRole("button", { name: "Delete handout" });
    await remove.click();
    await expect(manager.getByRole("button", { name: "Confirm delete" })).toBeVisible();
    await update({ body: "Find the east pier" });
    await expect(manager).toContainText("Player opens · 0 of 1");
    await expect(remove).toBeVisible();
    await remove.click();
    await manager.getByRole("button", { name: "Keep handout" }).click();
    await expect(manager.getByRole("button", { name: "Confirm delete" })).toHaveCount(0);
    await expect(recipients).toBeHidden();
    await present.click();
    await expect(recipient).not.toBeChecked();
    await expect(manager.getByRole("button", { name: "Show selected players" })).toBeDisabled();
    await manager.getByText("Review saved handout · " + title, { exact: true }).click();
    await expect(manager.getByLabel("Saved handout for presentation")).toContainText("Find the east pier");
    await present.click();
    await expect(library).toContainText("Find the east pier");
    await expect(library.getByRole("button", { name: "Mark as read" })).toBeVisible();
    await library.getByRole("button").filter({ hasText: title }).click();
    await expect(manager).toContainText("Player opens · 1 of 1");
    expect(acknowledgements.length).toBe(2);

    await update({ visibility: "gm_only", body: "The pier is a trap" });
    await expect(library).not.toContainText(title);
    await player.goto(path);
    await expect(player.getByText("This link is unavailable or you don’t have access.")).toBeVisible();
    await expect(library).not.toContainText("The pier is a trap");
    expect(acknowledgements.length).toBe(2);
  } finally {
    if (entry) await page.request.delete(tableApi + "/handouts/" + entry.id + "?expectedUpdatedAt=" + encodeURIComponent(entry.updatedAt), { headers: headers() });
    await phone.close();
  }
});
