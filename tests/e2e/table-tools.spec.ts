import { test, expect, type Page } from "@playwright/test";
import { expectEmberTable, tableApi, tableSeat } from "./table-seats.js";

function table(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Table tools", exact: true });
  const launcher = page.getByRole("button", { name: "Table tools", exact: true });
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  const tab = (name: string) => dialog.getByRole("tab", { name, exact: true });
  const tabPanel = dialog.getByRole("tabpanel");
  return { dialog, launcher, button, tab, tabPanel };
}

test("two seats coordinate a ready check, private vote, safety pause and shared clocks", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const phone = await browser.newContext({
    baseURL, extraHTTPHeaders: { Origin: baseURL! }, viewport: { width: 390, height: 844 }, reducedMotion: "reduce",
  });
  const peer = await phone.newPage();
  // On an HTTP LAN table, a phone may have getRandomValues but no randomUUID.
  await peer.addInitScript(() => { Object.defineProperty(crypto, "randomUUID", { value: undefined }); });
  const gm = table(page);
  const player = table(peer);
  const capture = async (seat: Page, file: string) => {
    if (process.env.OTTE_E2E_EVIDENCE === "true") await seat.screenshot({ path: info.outputPath(file), animations: "disabled" });
  };
  try {
    await page.setViewportSize({ width: 1366, height: 810 });
    await tableSeat(page, "gm");
    await tableSeat(peer, "player");
    await gm.launcher.press("Enter");
    await expect(gm.dialog).toBeVisible();
    await gm.tab("Ready").press("ArrowRight");
    await expect(gm.tab("Polls")).toBeFocused();
    await gm.tab("Polls").press("Home");
    await expect(gm.tab("Ready")).toBeFocused();
    await gm.button("Start ready check").click();
    await expect(player.launcher).toHaveText("Ready?");
    await player.launcher.click();
    await expect(player.button("Start ready check")).toHaveCount(0);
    await player.button("Wait").click();
    const row = gm.dialog.getByRole("listitem").filter({ hasText: "Demo Player" });
    await expect(row).toContainText("Wait");
    await player.button("Ready").click();
    await expect(row).toContainText("Ready");
    await capture(page, "ready-roster.png");
    await gm.button("Close check").click();
    await gm.button("Dismiss check").click();
    await expect(gm.button("Start ready check")).toBeVisible();
    await peer.keyboard.press("Escape");
    await expect(player.launcher).toBeFocused();

    await gm.tab("Polls").click();
    await gm.dialog.getByLabel("Question", { exact: true }).fill("Which route leads to the Ember Vault?");
    await gm.dialog.getByLabel("Option 1", { exact: true }).fill("Windward trail");
    await gm.dialog.getByLabel("Option 2", { exact: true }).fill("The drowned pass");
    await gm.button("Add option").click();
    await gm.dialog.getByLabel("Option 3", { exact: true }).fill("Smugglers’ tunnel");
    await gm.dialog.getByRole("checkbox", { name: "Conceal votes" }).check();
    await expect(gm.tabPanel).toContainText("Draft saved on this device");
    await page.reload();
    await expectEmberTable(page);
    await gm.launcher.click();
    await gm.tab("Polls").click();
    await expect(gm.tabPanel).toContainText("Draft restored from this device");
    await expect(gm.dialog.getByLabel("Option 3", { exact: true })).toHaveValue("Smugglers’ tunnel");
    await expect(gm.dialog.getByRole("checkbox", { name: "Conceal votes" })).toBeChecked();
    await expect(player.launcher).not.toHaveText("Vote");
    await gm.button("Start poll").click();
    await expect(player.launcher).toHaveText("Vote");
    await player.launcher.click();
    await player.button("Vote for Windward trail").click();
    await expect(gm.tabPanel.getByText("1 vote", { exact: true })).toBeVisible();
    for (const seat of [page, peer]) {
      expect(await seat.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("otte:draft:table-poll:")))).toEqual([]);
    }
    const hostView = await page.request.get(tableApi + "/campaigns/camp_demo/table-tools");
    expect(hostView.ok()).toBe(true);
    const poll = (await hostView.json()).poll;
    expect(poll).toMatchObject({ concealed: true, totalVotes: 1 });
    for (const key of ["myVote", "counts", "votes"]) expect(poll).not.toHaveProperty(key);
    await peer.reload();
    await expect(player.launcher).toHaveText("1 vote");
    await player.launcher.click();
    await expect(player.button("Vote for Windward trail")).toHaveAttribute("aria-pressed", "true");
    await player.button("Vote for The drowned pass").click();
    await expect(player.button("Vote for The drowned pass")).toHaveAttribute("aria-pressed", "true");
    await capture(peer, "private-ballot-phone.png");
    await gm.button("Close poll").click();
    await expect(player.tabPanel.getByText("Poll closed", { exact: true })).toBeVisible();
    await expect(gm.tabPanel.getByRole("listitem").filter({ hasText: "The drowned pass" })).toContainText("1");
    await capture(page, "poll-result.png");
    await gm.button("Save totals and dismiss").click();
    await expect(player.dialog.getByRole("region", { name: "Recent results" })).toContainText("Which route");
    await gm.button("Clear history").click();
    await gm.button("Delete saved results").click();
    await expect(gm.button("Clear history")).toHaveCount(0);

    await gm.tab("Timer").click();
    await gm.dialog.getByLabel("Timer name").fill("Scouting break");
    await gm.button("Close table tools").click();
    await gm.launcher.click();
    await gm.tab("Timer").click();
    await expect(gm.dialog.getByLabel("Timer name")).toHaveValue("Scouting break");
    await gm.button("Start timer").click();
    await player.tab("Timer").click();
    const countdown = player.dialog.getByRole("timer", { name: "Scouting break" });
    await expect(countdown).toHaveText(/\d+:\d{2}/);
    await player.button("Request pause").click();
    await expect(gm.dialog.getByRole("alert")).toContainText("Pause requested");
    await expect(gm.button("Resume timer")).toBeDisabled();
    await expect(player.dialog.getByText("Paused", { exact: true })).toBeVisible();
    await expect(gm.dialog.getByRole("timer")).toHaveText((await countdown.textContent())!);
    await capture(page, "pause-countdown.png");
    await gm.button("End pause").click();
    await gm.button("Resume timer").click();
    await expect(player.dialog.getByText("Running", { exact: true })).toBeVisible();
    await gm.button("Clear timer").click();
    await expect(countdown).toHaveCount(0);

    await gm.tab("Clocks").click();
    await player.tab("Clocks").click();
    for (const [name, size, color] of [["Vault alarm", "6", "Ember"], ["Sentries return", "4", "Jade"]] as const) {
      if (name !== "Vault alarm") await gm.button("New clock").click();
      await gm.dialog.getByLabel("Clock name").fill(name);
      await gm.dialog.getByLabel("Segments").selectOption(size);
      await gm.dialog.getByText(color, { exact: true }).click();
      await gm.button("Add clock").click();
      const meter = player.dialog.getByRole("meter", { name });
      await expect(meter).toHaveAttribute("aria-valuemax", size);
      await gm.button("Advance " + name).click();
      await expect(meter).toHaveAttribute("aria-valuenow", "1");
      await gm.button("Advance " + name).click();
      await expect(meter).toHaveAttribute("aria-valuenow", "2");
      await expect(player.button("Advance " + name)).toHaveCount(0);
    }
    await capture(page, "progress-clocks.png");
    await capture(peer, "progress-clocks-phone.png");
    await expect(player.button("Request pause")).toBeInViewport();
    expect(await player.dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await player.tabPanel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    // The shared reduced-motion token is 0.001ms. Chromium serializes durations in seconds.
    const ring = player.dialog.getByRole("meter", { name: "Vault alarm" }).locator("circle.filled").first();
    for (const target of [player.dialog, ring]) {
      const duration = await target.evaluate((el) => Number.parseFloat(getComputedStyle(el).transitionDuration));
      expect(duration).toBeLessThanOrEqual(0.000001);
    }
    await gm.button("Edit Vault alarm").click();
    await gm.dialog.getByLabel("Clock name").fill("Unsent alarm name");
    await gm.button("Back").click();
    await gm.button("Advance Vault alarm").click();
    await expect(gm.dialog.getByRole("meter", { name: "Vault alarm" })).toHaveAttribute("aria-valuenow", "3");
    await gm.button("Edit Vault alarm").click();
    await expect(gm.dialog.getByLabel("Clock name")).toHaveValue("Unsent alarm name");
    await expect(gm.button("Save clock")).toBeDisabled();
    await gm.button("Discard draft").click();
    await expect(gm.dialog.getByRole("meter", { name: "Vault alarm" })).toHaveAttribute("aria-valuenow", "3");
    for (const name of ["Sentries return", "Vault alarm"]) {
      await gm.button("Edit " + name).click();
      await gm.button("Delete").click();
      await gm.button("Remove clock").click();
      await expect(player.dialog.getByRole("meter", { name })).toHaveCount(0);
    }
    await gm.button("Close table tools").click();
    await expect(gm.launcher).toBeFocused();
  } finally { await phone.close(); }
});
