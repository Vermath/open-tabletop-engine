import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { expectEmberTable, tableApi, tableSeat } from "./table-seats.js";

const campaign = "/campaigns/camp_demo";
const headers = () => ({ "idempotency-key": "catch-up:" + randomUUID() });

async function review(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Table tools" });
  await page.getByRole("button", { name: "Table tools", exact: true }).click();
  const region = dialog.getByRole("region", { name: "Catch up" });
  const toggle = dialog.getByRole("button", { name: "Catch up", exact: true });
  await expect(region.or(toggle)).toBeVisible();
  if (!await region.isVisible()) await toggle.click();
  return region;
}

test("a phone seat returns to public activity, jumps to requests and keeps its place across visits", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(150_000);
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: "reduce",
    extraHTTPHeaders: { Origin: baseURL! } });
  const player = await phone.newPage();
  const suffix = randomUUID().slice(0, 8);
  const first = "The bridge has fallen. " + suffix;
  const second = "We found a ford. " + suffix;
  const secret = "Watch the west bank. " + suffix;
  const note = "The Rivermarch ferry " + suffix;
  const records: Array<{ path: string; updatedAt: string }> = [];
  async function post(path: string, data: object) {
    const response = await page.request.post(tableApi + path, { headers: headers(), data });
    expect(response.ok(), await response.text()).toBe(true);
    const result = await response.json();
    if (path === "/chat/messages" || path === campaign + "/journal") {
      records.push({ path: (path === "/chat/messages" ? path : "/journal") + "/" + result.id, updatedAt: result.updatedAt });
    }
    return result;
  }
  try {
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    const initial = await review(player);
    await initial.getByRole("button", { name: "Step away" }).click();
    await expect(initial).toContainText("Bookmark set");
    await player.keyboard.press("Escape");

    await post("/chat/messages", { campaignId: "camp_demo", body: first, visibility: "public" });
    await post("/chat/messages", { campaignId: "camp_demo", body: secret, visibility: "whisper", recipientUserIds: ["usr_demo_player"] });
    await post("/dice/roll", { campaignId: "camp_demo", formula: "1d20+731", visibility: "public" });
    await post(campaign + "/journal", { title: note, body: "The ferryman is waiting.", visibility: "public" });
    const request = await post(campaign + "/party-roll-requests", { actorIds: ["act_valen"], rollId: "skill-perception" });

    await player.reload();
    await expectEmberTable(player);
    const caught = await review(player);
    await expect(caught).toContainText("While you were away");
    await expect(caught).toContainText(first);
    await expect(caught).toContainText("1d20+731");
    await expect(caught).toContainText(note);
    await expect(caught).not.toContainText(secret);
    await expect(caught.getByRole("button", { name: /Roll requested.*Perception Check/ })).toBeVisible();
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await player.screenshot({ path: info.outputPath("catch-up-phone.png"), animations: "disabled" });
    }

    await caught.getByRole("button", { name: /Roll requested.*Perception Check/ }).click();
    const roster = player.getByRole("dialog", { name: "My rolls" }).locator('[data-request="' + request.id + '"]');
    await expect(roster).toBeFocused();
    await roster.getByRole("button", { name: "Roll Perception Check" }).click();
    await expect(roster).toContainText(/1d20.* = -?\d+/);
    await player.keyboard.press("Escape");

    await (await review(player)).getByRole("button").filter({ hasText: note }).click();
    await expect(player.getByRole("article", { name: "Journal entry " + note })).toHaveAttribute("data-current", "true");
    await (await review(player)).getByRole("button").filter({ hasText: first }).click();
    await expect(player.getByRole("article").filter({ hasText: first })).toBeFocused();
    const inbox = await review(player);
    await inbox.getByRole("button", { name: "Mark as seen" }).click();
    await expect(inbox).toContainText("All caught up");
    const checkpoint = await player.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("otte:catch-up:"))
      .map((key) => localStorage.getItem(key)).join(""));
    expect(checkpoint).toContain("through");
    expect(checkpoint).not.toContain(suffix);
    await player.close();

    await post("/chat/messages", { campaignId: "camp_demo", body: second, visibility: "public" });
    const returned = await phone.newPage();
    await tableSeat(returned, "player");
    const updates = await review(returned);
    await expect(updates).toContainText(second);
    await expect(updates).toContainText("While you were away");
    await expect(updates).not.toContainText(first);
    await expect(updates).not.toContainText(secret);
    await expect(updates).not.toContainText("Roll requested");
    await updates.getByRole("button", { name: "Mark as seen" }).click();
    await expect(updates).toContainText("All caught up");

    // Headless contexts keep every tab visible. Model a tab switch separately
    // from an explicit bookmark or closing the page altogether.
    const third = "The ferry is here. " + suffix;
    await returned.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await post("/chat/messages", { campaignId: "camp_demo", body: third, visibility: "public" });
    await expect(updates).toContainText(third);
    await returned.evaluate(() => {
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(updates).toContainText("While you were away");
    await expect(updates).not.toContainText(second);
    await updates.getByRole("button", { name: "Mark as seen" }).click();
    await expect(updates).toContainText("All caught up");
  } finally {
    await phone.close();
    for (const record of records) {
      const result = await page.request.delete(tableApi + record.path, {
        headers: headers(), params: { expectedUpdatedAt: record.updatedAt },
      });
      expect(result.ok(), await result.text()).toBe(true);
    }
  }
});
