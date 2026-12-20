import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { draftContains, withPendingSnapshot } from "./pending-snapshot.js";
import { expectEmberTable, tableApi, tableRoute, tableSeat } from "./table-seats.js";

test("a GM reviews the party, withdraws a private request and discloses a new goal to one phone seat", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 },
    reducedMotion: "reduce", extraHTTPHeaders: { Origin: baseURL! } });
  const player = await phone.newPage();
  const campaign = tableApi + "/campaigns/camp_demo";
  const first = "Listen for a latch. " + randomUUID().slice(0, 8);
  const second = "Search for prints. " + randomUUID().slice(0, 8);
  try {
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    const open = page.getByRole("button", { name: /^Party rolls/ });
    await open.click();
    const host = page.getByRole("dialog", { name: "Party rolls" });
    const target = player.getByRole("dialog", { name: "My rolls" });
    const prompt = player.getByRole("button", { name: "Review Perception Check · Valen Ash", exact: true });
    const select = host.getByRole("checkbox", { name: "Valen Ash", exact: true });
    const instructions = host.getByLabel("Instructions for selected players");
    const dc = host.getByLabel("DC (optional)", { exact: true });
    const send = host.getByRole("button", { name: "Request roll", exact: true });
    await host.getByLabel("Skill check or save").selectOption("skill-perception");
    await select.check();
    await instructions.fill(first);
    await dc.fill("17");
    await expect(host.getByLabel("Show DC to")).toHaveValue("gm_only");
    await expect(host).toContainText("Draft saved on this device");
    await page.reload();
    await expectEmberTable(page);
    await open.click();
    await expect(instructions).toHaveValue(first);
    await expect(select).toBeChecked();
    await expect(host).toContainText("Draft restored from this device");
    const before = await player.request.get(campaign + "/snapshot");
    expect(before.ok()).toBe(true);
    expect(await before.text()).not.toContain(first);
    const requestPath = campaign + "/party-roll-requests";
    await page.route(tableRoute(requestPath), (route) => route.fulfill({
      status: 503, json: { statusCode: 503, message: "No roll requested" }
    }), { times: 1 });
    await send.click();
    await expect(host.getByRole("alert")).toContainText("No roll requested");
    await expect(instructions).toHaveValue(first);
    await expect(select).toBeChecked();
    await expect(host).toContainText("Draft restored from this device");
    await send.click();
    const active = host.getByRole("region", { name: "Perception Check" }).filter({ hasText: first });
    await expect(active).toContainText("DC 17");
    await expect(active).toContainText("GMs only");
    await prompt.click();
    const withdrawn = target.getByRole("region", { name: "Perception Check" }).filter({ hasText: first });
    await expect(withdrawn).toBeFocused();
    await expect(withdrawn).not.toContainText("DC 17");
    const visible = await player.request.get(campaign + "/snapshot");
    const record = (await visible.json()).partyRollRequests.find((row: { instruction?: string }) => row.instruction === first);
    expect(record).toBeTruthy();
    expect(record).not.toHaveProperty("challenge");
    await active.getByRole("button", { name: "Withdraw request" }).click();
    await active.getByRole("button", { name: "Confirm withdrawal" }).click();
    await expect(withdrawn).toContainText("Closed");
    await expect(withdrawn.getByRole("button")).toHaveCount(0);
    await player.keyboard.press("Escape");
    await expect(prompt).toHaveCount(0);
    await player.reload();
    await expectEmberTable(player);
    await expect(prompt).toHaveCount(0);

    await expect(instructions).toHaveValue("");
    await select.check();
    await instructions.fill(second);
    await dc.fill("12");
    await host.getByLabel("Required successes").selectOption("any");
    await host.getByLabel("Show DC to").selectOption("recipients");
    // A realtime result can reach the GM while the post-save snapshot is still loading.
    const stored = () => draftContains(page, "party-roll", second);
    expect(await stored()).toBe(true);
    await withPendingSnapshot(page, requestPath, () => send.click(), async () => {
      await expect(instructions).toHaveValue("");
      await expect(select).not.toBeChecked();
      expect(await stored()).toBe(false);
    });
    await prompt.click();
    const visibleCheck = target.getByRole("region", { name: "Perception Check" }).filter({ hasText: second });
    await expect(visibleCheck).toContainText("DC 12");
    expect(await target.evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth + 1)).toBe(true);
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await player.screenshot({ path: info.outputPath("party-review-phone.png"), animations: "disabled" });
    }
    await visibleCheck.getByRole("button", { name: "Roll Perception Check" }).click();
    await expect(visibleCheck).toContainText(/1d20.* = -?\d+ · (Passed|Below DC)/);
    await expect(visibleCheck).not.toContainText("Group");
    const completed = host.getByRole("region", { name: "Perception Check" }).filter({ hasText: second });
    await expect(completed).toContainText(/Group (succeeds|falls short)/);
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await completed.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("party-results.png"), animations: "disabled" });
    }
    await page.reload();
    await expectEmberTable(page);
    await open.click();
    await expect(completed).toContainText(/1d20.* = -?\d+/);
    await expect(instructions).toHaveValue("");
    await expect(select).not.toBeChecked();
  } finally { await phone.close(); }
});
