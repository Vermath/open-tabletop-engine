import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import { blockNextDraftRemoval } from "./device-drafts.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi, tableSeat } from "./table-seats.js";

test("the GM can resolve a repeated hour and collect RSVPs across time zones without sharing prep", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(150_000);
  const phone = await browser.newContext({
    baseURL, extraHTTPHeaders: { Origin: baseURL! }, viewport: { width: 390, height: 844 },
    timezoneId: "America/Los_Angeles", locale: "en-US", reducedMotion: "reduce",
  });
  const player = await phone.newPage();
  const capture = async (seat: Page, name: string) => {
    if (process.env.OTTE_E2E_EVIDENCE === "true") await seat.screenshot({ path: info.outputPath(name), animations: "disabled" });
  };
  const label = "Ember Vault game night";
  const secret = "The archmage’s secret pact";
  const note = "Do not reveal the false gate " + Date.now();
  const year = new Date().getUTCFullYear() + 3;
  const sundays = (month: number, which: number) => (7 - new Date(Date.UTC(year, month, 1)).getUTCDay()) % 7 + 1 + 7 * (which - 1);
  const day = (month: number, which: number) => new Date(Date.UTC(year, month, sundays(month, which))).toISOString().slice(0, 10);
  const finalTime = new Date(Date.UTC(year, 10, sundays(10, 1), 6, 30)).toISOString();
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await selectInspectorPanel(page, "Sessions");
    const desk = page.getByRole("region", { name: "Session Desk" });
    await desk.getByRole("button", { name: "Plan session", exact: true }).click();
    const draft = desk.getByRole("form", { name: "Plan campaign session" });
    await draft.getByRole("textbox", { name: "Session title" }).fill(secret);
    await draft.getByRole("textbox", { name: "Session notes" }).fill(note);
    await expect(draft).toContainText("Draft saved on this device");
    await page.reload();
    await desk.getByRole("button", { name: "Plan session", exact: true }).click();
    await expect(draft.getByRole("textbox", { name: "Session notes" })).toHaveValue(note);
    await expect(draft).toContainText("Draft restored from this device");
    const pending = await page.request.get(tableApi + "/campaigns/camp_demo/sessions");
    expect(pending.ok()).toBe(true);
    expect(await pending.text()).not.toContain(note);
    await draft.getByRole("button", { name: "Save", exact: true }).click();
    const saved = desk.getByRole("form", { name: "Edit session " + secret });
    await saved.getByRole("button", { name: "Plan with the table" }).click();
    const planner = page.getByRole("dialog", { name: "Session dates" });
    await expect(planner.getByLabel("Public name")).not.toHaveValue(secret);
    await planner.getByLabel("Public name").fill(label);
    await planner.getByRole("combobox", { name: "Time zone", exact: true }).selectOption("America/New_York");
    const option = (index: number) => planner.getByLabel("Option " + index, { exact: true });
    const share = planner.getByRole("button", { name: "Ask availability" });
    await option(1).fill(day(2, 2) + "T02:30");
    await expect(planner.getByRole("alert")).toContainText("doesn’t exist");
    await expect(share).toBeDisabled();
    await option(1).fill(day(10, 1) + "T01:30");
    await option(2).fill(day(10, 2) + "T16:00");
    await expect(share).toBeDisabled();
    await planner.getByRole("radio", { name: /Second/ }).check();
    await planner.getByRole("button", { name: "Close session dates" }).click();
    await saved.getByRole("button", { name: "Plan with the table" }).click();
    await expect(planner).toContainText("Draft restored from this device");
    await expect(planner.getByRole("radio", { name: /Second/ })).toBeChecked();
    await blockNextDraftRemoval(page, "session-dates");
    await planner.getByRole("button", { name: "Discard draft" }).click();
    await expect(planner).toContainText("Couldn’t remove the draft from this device");
    await expect(planner.getByLabel("Public name")).toHaveValue(label);
    await capture(page, "date-composer.png");
    await share.click();

    const launcher = player.getByRole("button", { name: "Table tools", exact: true });
    await expect(launcher).toHaveText("Dates?");
    await launcher.click();
    const dates = player.getByRole("dialog", { name: "Table tools" });
    await expect(dates.getByRole("tab", { name: "Dates" })).toHaveAttribute("aria-selected", "true");
    await expect(dates).toContainText(label);
    await expect(dates).toContainText("America/Los Angeles");
    await expect(dates.locator("time").first()).toHaveAttribute("datetime", finalTime);
    await expect(dates.locator("time").first()).toContainText("11:30");
    const view = await player.request.get(tableApi + "/campaigns/camp_demo/table-tools");
    const payload = await view.text();
    for (const privateText of [secret, note, "sessionId", "replies"]) expect(payload).not.toContain(privateText);
    const answer = (index: number, choice: string) => dates.getByRole("group", { name: "Option " + index })
      .getByRole("button", { name: choice, exact: true }).click();
    await answer(1, "Yes");
    await player.reload();
    await expect(launcher).toHaveText("Dates?");
    await launcher.click();
    await expect(dates).toContainText("Draft restored from this device");
    await blockNextDraftRemoval(player, "session-reply");
    await dates.getByRole("button", { name: "Discard draft" }).click();
    await expect(dates).toContainText("Couldn’t remove the draft from this device");
    await expect(dates.getByRole("group", { name: "Option 1" }).getByRole("button", { name: "Yes" })).toHaveAttribute("aria-pressed", "true");
    await expect(dates.getByRole("button", { name: "Save availability" })).toBeDisabled();
    await expect(planner).not.toContainText("Best turnout");
    await answer(2, "Maybe");
    await dates.getByRole("button", { name: "Save availability" }).click();
    await expect(dates.getByRole("status")).toContainText("Availability saved");
    await expect(planner.getByText("Best turnout")).toBeVisible();
    await planner.getByRole("button", { name: "Choose option 1" }).click();
    await capture(page, "date-turnout.png");
    await planner.getByRole("button", { name: "Confirm date" }).click();
    const rsvp = dates.getByRole("group", { name: "Your RSVP" });
    await expect(rsvp.getByRole("button", { name: "Yes" })).toHaveAttribute("aria-pressed", "false");
    await rsvp.getByRole("button", { name: "Yes" }).click();
    await dates.getByRole("button", { name: "Save RSVP" }).click();
    await expect(planner).toContainText("Demo Player");
    await expect(dates.getByRole("status")).toContainText("RSVP saved");
    await capture(player, "date-rsvp-phone.png");
    expect(await dates.getByRole("tabpanel").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await player.context().setOffline(true);
    const [calendar] = await Promise.all([
      player.waitForEvent("download"),
      dates.getByRole("button", { name: "Save calendar file (.ics)" }).click(),
    ]);
    const calendarText = await readFile(await calendar.path(), "utf8");
    expect(calendarText).toContain("DTSTART:" + finalTime.replace(/[-:]/g, "").replace(".000", ""));
    expect(calendarText).toContain("SUMMARY:" + label);
    expect(calendarText).not.toMatch(/ATTENDEE|ORGANIZER|Demo Player|archmage/);
    await player.context().setOffline(false);
    await player.reload();
    await expect(launcher).toHaveText("Dates");
    await launcher.click();
    await expect(rsvp.getByRole("button", { name: "Yes" })).toHaveAttribute("aria-pressed", "true");
    await planner.getByRole("button", { name: "Back to session" }).click();
    await expect(saved.getByLabel("Session scheduled time")).not.toHaveValue("");
    await expect(saved.getByLabel("Session scheduled time")).toBeDisabled();
    await saved.getByRole("button", { name: "Manage RSVPs" }).click();
    await planner.getByRole("button", { name: "Withdraw shared dates" }).click();
    await planner.getByRole("button", { name: "Withdraw dates" }).click();
    await expect(dates).toContainText("No shared dates");
    await expect(saved.getByLabel("Session scheduled time")).toBeEnabled();
    await saved.getByRole("button", { name: "Delete", exact: true }).click();
    await saved.getByRole("button", { name: "Confirm delete" }).click();
    await expect(saved).toHaveCount(0);
  } finally { await phone.close(); }
});
