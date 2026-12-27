import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { temporaryChat } from "./chat-fixture.js";
import { openCreatorStep } from "./creator-steps.js";
import { expectCurrentCampaign, watchForSentText } from "./table-seats.js";

const button = (parent: Locator | Page, name: string) => parent.getByRole("button", { name, exact: true });
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const preview = (panel: Locator) => panel.getByRole("region", { name: "Authoritative character sheet preview" });
const playerEditor = (page: Page) => dialog(page, "Plan a character");
const reviewer = (page: Page) => dialog(page, "Review character plan");
const title = (panel: Locator) => panel.getByRole("textbox", { name: "Character name" });

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

async function command(page: Page, label: string) {
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "Command palette search" });
  await expect(search).toBeFocused();
  await search.fill(label);
  await search.press("Enter");
}

async function open(page: Page, live: string, table: string) {
  await page.goto(live);
  await expectCurrentCampaign(page, table);
  await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected", { timeout: 15_000 });
}

async function fits(panel: Locator) {
  await expect.poll(() => panel.evaluate((dialog) => {
    const bounds = dialog.getBoundingClientRect();
    const body = dialog.querySelector(".creator-body")!;
    return body.scrollWidth <= body.clientWidth && dialog.scrollWidth <= dialog.clientWidth &&
      bounds.left >= 0 && bounds.right <= innerWidth + 0.01 && bounds.bottom <= innerHeight + 0.01 &&
      [...dialog.querySelectorAll("button")].every((button) => {
        const box = button.getBoundingClientRect();
        return !box.width || box.height >= 44;
      });
  })).toBe(true);
}

async function inspect(gm: Page, name: string) {
  const inbox = button(gm, "Review character plans");
  await expect(inbox).toContainText("1", { timeout: 15_000 });
  await inbox.press("Enter");
  await button(dialog(gm, "Character plans"), "Review " + name).press("Enter");
  await expect(preview(reviewer(gm))).toBeVisible();
  await expect(title(reviewer(gm))).toHaveValue(name);
  await expect(reviewer(gm).getByRole("combobox", { name: "Character owner" })).toHaveCount(0);
}

test("a phone player keeps a local draft, requests GM review, receives feedback and gets the edited character", async ({ page: gm, browser }, info) => {
  test.setTimeout(120_000);
  const table = "Charter " + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, table);
  const player = await browser.newPage({ viewport: { width: 320, height: 740 } });
  try {
    await campaign.invitePlayer(player);
    await gm.setViewportSize({ width: 1440, height: 900 });
    await Promise.all([open(gm, campaign.live, table), open(player, campaign.live, table)]);
    const name = "Willow " + randomUUID().slice(0, 8);
    const sent = watchForSentText(player, name);
    const creates: string[] = [];
    for (const seat of [gm, player]) seat.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/characters")) creates.push(seat === gm ? "gm" : "player");
    });
    await command(player, "font size");
    await player.getByRole("combobox", { name: "Text size", exact: true }).selectOption("largest");
    await player.getByRole("region", { name: "Manage workspace panel" }).getByRole("button", { name: "Close", exact: true }).click();
    const entry = (page: Page) => page.getByRole("region", { name: "Character options" });
    await expect(button(entry(gm), "Create a character")).toBeVisible();
    await button(player, "Sheet · full screen").click();
    const start = button(entry(player), "Open character planner");
    await expect(start).toBeInViewport();
    await expect(button(entry(player), "Create a character")).toHaveCount(0);
    await capture(player, info, "phone-start");
    await start.press("Enter");
    const panel = playerEditor(player);
    await panel.getByRole("radio", { name: /^Wizard/ }).click();
    await button(panel, "Quick build").click();
    await title(panel).fill(name);
    await expect(preview(panel)).toBeVisible();
    await expect(panel.getByRole("combobox", { name: "Character owner" })).toHaveCount(0);
    await expect(button(panel, "Create character")).toHaveCount(0);
    await expect(panel).toContainText("Draft saved in this browser");
    await fits(panel);
    await capture(player, info, "phone-ready");
    // The player opens a public actor identity, not the GM's private sheet.
    // Include it in the incoming snapshot before following its link.
    const keeper = await gm.request.post(campaign.url + "/systems/dnd-5e-srd/characters", {
      headers: { "idempotency-key": randomUUID() },
      data: { templateId: "fighter", name: "Gate keeper", ownerUserId: "usr_demo_gm" }
    });
    await expect(keeper).toBeOK();
    const keeperId = (await keeper.json()).actor.id;
    await player.reload();
    await expectCurrentCampaign(player, table);
    await open(player, campaign.live + "/actor/" + keeperId, table);
    await expect(player.locator(".actor-identity h2")).toHaveText("Gate keeper");
    await expect(player.locator('[aria-label="Private character sheet"]')).toBeVisible();
    await command(player, "Plan a character");
    await button(player, "Resume saved draft").click();
    await expect(title(panel)).toHaveValue(name);
    await expect(preview(panel)).toBeVisible();
    await expect(button(gm, "Review character plans")).toHaveCount(0);
    expect(sent).toEqual([]);
    await button(panel, "Send to GM").click();
    await expect(panel).toBeHidden();
    expect(sent).toEqual(["POST"]);
    await inspect(gm, name);
    await capture(gm, info, "gm-review");
    const review = reviewer(gm);
    await review.getByText("Request changes", { exact: true }).click();
    const note = "Choose the full name your Wizard uses at the academy.";
    const feedback = review.getByRole("textbox", { name: "Note for the player" });
    await feedback.fill(note);
    // Rebuilding the choices should not clear the unsent note or allow approval.
    await openCreatorStep(review, "Skills");
    const learned = review.getByRole("checkbox", { name: /class skill/, checked: true }).first();
    const skill = (await learned.getAttribute("aria-label"))!;
    await learned.uncheck();
    await button(review, "Fill choices").click();
    await expect(feedback).toHaveValue(note);
    await expect(button(review, "Approve and create")).toBeDisabled();
    await button(review, "Undo suggestions").click();
    await expect(review.getByRole("group", { name: "Skills choices", exact: true })).toBeVisible();
    await review.getByRole("checkbox", { name: skill, exact: true }).check();
    await openCreatorStep(review, "Finish");
    await expect(feedback).toHaveValue(note);
    await expect(button(review, "Approve and create")).toBeDisabled();
    const received = player.waitForResponse(async (response) =>
      response.ok() && response.url().includes(campaign.id + "/snapshot") &&
      (await response.json().catch(() => ({}))).characterPlans?.[0]?.feedback === note);
    await button(review, "Send feedback").click();
    await expect(review).toBeHidden();
    await received;

    // A new invitation for the same account and role on a second device
    // must keep the submitted choices and the GM's private feedback intact.
    const secondDevice = await browser.newPage();
    try {
      await campaign.invitePlayer(secondDevice);
      await open(secondDevice, campaign.live, table);
      await command(secondDevice, "Plan a character");
      await expect(dialog(secondDevice, "Your character plan")).toContainText(note);
    } finally {
      await secondDevice.close();
    }
    await player.reload();
    await expectCurrentCampaign(player, table);
    await command(player, "Plan a character");
    const inbox = dialog(player, "Your character plan");
    await expect(inbox).toContainText(note);
    await fits(inbox);
    await capture(player, info, "phone-feedback");
    await button(inbox, "Edit plan").click();
    const revised = name + " of Morningstar";
    await title(panel).fill(revised);
    await expect(preview(panel)).toBeVisible();
    await button(panel, "Resend to GM").click();
    await expect(panel).toBeHidden();
    await inspect(gm, revised);
    await title(review).fill(revised + " Hall");
    expect(creates).toEqual([]);
    const response = gm.waitForResponse((item) => item.request().method() === "POST" && item.url().endsWith("/characters"));
    await button(review, "Approve and create").click();
    const result = await response;
    expect(result.ok()).toBe(true);
    const { actor, items } = await result.json();
    expect(actor).toMatchObject({ ownerUserId: "usr_demo_player", name: revised + " Hall", data: { level: 1, dnd5eCharacterCreation: { templateId: "wizard" } } });
    expect(items.length).toBeGreaterThan(0);
    await expect(button(gm, "Review character plans")).toHaveCount(0);
    await expect(review).toBeHidden();
    expect(creates).toEqual(["gm"]);
    await expect.poll(async () => {
      const current = await player.request.get(campaign.url + "/snapshot");
      return (await current.json()).actors.find((row: { id: string }) => row.id === actor.id)?.ownerUserId;
    }).toBe("usr_demo_player");

    const own = button(entry(player), "My character " + actor.name);
    await expect(player.locator('[aria-label="Private character sheet"]')).toBeVisible();
    await expect(own).toBeVisible({ timeout: 15_000 });
    await own.scrollIntoViewIfNeeded();
    await capture(player, info, "phone-return");
    // The clickable area includes both 1px borders. Measure the contents separately.
    const layout = await own.evaluate((button) => ({
      targetHeight: button.getBoundingClientRect().height,
      overflowX: button.scrollWidth - button.clientWidth,
      overflowY: button.scrollHeight - button.clientHeight
    }));
    expect(layout.targetHeight).toBeGreaterThanOrEqual(44);
    expect(layout).toMatchObject({ overflowX: 0, overflowY: 0 });
    await own.press("Enter");
    const identity = player.locator(".actor-identity h2");
    await expect(identity).toHaveText(actor.name);
    await expect(identity).toBeFocused();
    await expect(identity).toBeInViewport();
    await expect(player.getByRole("region", { name: "Actor at a glance" })).toBeVisible();
    await expect(entry(player)).toHaveCount(0);
  } finally {
    await player.close();
    await campaign.remove();
  }
});

test("withdrawing a plan closes stale GM approval and the downloaded choices require a fresh local owner", async ({ page: gm, browser }) => {
  test.setTimeout(100_000);
  const table = "Beacon " + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, table);
  const player = await browser.newPage();
  try {
    await campaign.invitePlayer(player);
    await Promise.all([open(gm, campaign.live, table), open(player, campaign.live, table)]);
    await command(player, "Plan a character");
    const panel = playerEditor(player);
    const name = "Aster " + randomUUID().slice(0, 8);
    await button(panel, "Quick build").click();
    await title(panel).fill(name);
    await expect(preview(panel)).toBeVisible();
    const download = player.waitForEvent("download");
    await button(panel, "Download plan").click();
    const file = await (await download).path();
    const text = await readFile(file, "utf8");
    expect(JSON.parse(text).choices.name).toBe(name);
    expect(text).not.toMatch(/ownerUserId|usr_demo_|memberId|scoreRoll|campaignId|derived/);
    await button(panel, "Send to GM").click();
    await expect(panel).toBeHidden();
    await inspect(gm, name);
    await command(player, "Plan a character");
    const inbox = dialog(player, "Your character plan");
    await button(inbox, "Withdraw plan").press("Enter");
    await expect(button(inbox, "Keep plan")).toBeFocused();
    await player.keyboard.press("Escape");
    await expect(button(inbox, "Withdraw plan")).toBeFocused();
    await button(inbox, "Withdraw plan").click();
    await button(inbox, "Confirm withdrawal").click();
    await expect(dialog(gm, "Plan changed")).toBeVisible({ timeout: 15_000 });
    await expect(button(gm, "Approve and create")).toHaveCount(0);
    await button(gm, "Close review").click();
    await button(gm, "Open character creator").click();
    const local = dialog(gm, "Character creator");
    await local.getByLabel("Character plan file").setInputFiles(file);
    await expect(title(local)).toHaveValue(name);
    await expect(preview(local)).toBeVisible();
    const owner = local.getByRole("combobox", { name: "Character owner" });
    await expect(owner).toHaveValue("");
    await expect(button(local, "Create character")).toBeDisabled();
    await owner.selectOption("usr_demo_player");
    await expect(button(local, "Create character")).toBeEnabled();
  } finally {
    await player.close();
    await campaign.remove();
  }
});

test("a player checks Party before sending again after a lost plan response and GM approval", async ({ page: gm, browser }, info) => {
  test.setTimeout(90_000);
  const table = "Echo " + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, table);
  const player = await browser.newPage();
  try {
    await campaign.invitePlayer(player);
    await Promise.all([open(gm, campaign.live, table), open(player, campaign.live, table)]);
    await command(player, "Plan a character");
    const panel = playerEditor(player);
    const name = "Fern " + randomUUID().slice(0, 8);
    await button(panel, "Quick build").click();
    await title(panel).fill(name);
    await expect(preview(panel)).toBeVisible();
    const plans = "**/campaigns/" + campaign.id + "/character-plans";
    const submissions: string[] = [];
    player.on("request", request => {
      if (request.url().endsWith("/character-plans")) submissions.push(request.method());
    });
    // Commit the player's request but disconnect before the browser gets its receipt.
    await player.route(plans, async route => {
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      await route.abort("failed");
    }, { times: 1 });
    const failure = player.waitForEvent("requestfailed", request => request.url().endsWith("/character-plans"));
    await button(panel, "Send to GM").click();
    await failure;
    await inspect(gm, name);
    const created = gm.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/characters"));
    await button(reviewer(gm), "Approve and create").click();
    expect((await created).ok()).toBe(true);
    await expect(reviewer(gm)).toBeHidden();
    await player.reload();
    await expectCurrentCampaign(player, table);
    const party = player.getByRole("region", { name: "Party", exact: true });
    await expect(party.getByRole("button").filter({ hasText: name })).toHaveCount(1);
    await button(player.locator("#workspace-sidebar"), "Plan a character").click();
    const recovery = dialog(player, "Recover character draft?");
    await expect(recovery).toContainText("Check Party");
    await capture(player, info, "check-party");
    await button(recovery, "Resume saved draft").click();
    await expect(title(panel)).toHaveValue(name);
    await expect(preview(panel)).toBeVisible();
    await expect(panel).toContainText("Check Party");
    expect(submissions).toEqual(["POST"]);
    await expect(button(gm, "Review character plans")).toHaveCount(0);
  } finally {
    await player.close();
    await campaign.remove();
  }
});
