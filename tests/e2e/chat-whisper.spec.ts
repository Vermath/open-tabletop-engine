import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { CampaignMember, ChatMessage } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { capture } from "./map-drawing.js";
import { tableApi, tableRoute, tableSeat } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const chat = tableApi + "/chat/messages";
const chatRoute = tableRoute(chat);
const headers = () => ({ "idempotency-key": randomUUID() });

test("a phone player chooses two whisper recipients and keeps the draft private when a seat leaves", async ({ browser, page, baseURL }, info) => {
  test.setTimeout(140_000);
  const extraHTTPHeaders = { Origin: baseURL! };
  const phone = await browser.newContext({ baseURL, extraHTTPHeaders, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" });
  const guest = await browser.newContext({ baseURL, extraHTTPHeaders });
  const player = await phone.newPage();
  const nonce = randomUUID().slice(0, 8);
  const email = "scout-" + nonce + "@example.test";
  const displayName = "Scout " + nonce;
  const secret = "Three lanterns " + nonce;
  const box = player.getByRole("textbox", { name: "Chat message", exact: true });
  const send = player.getByRole("button", { name: "Send chat command" });
  const picker = player.getByRole("dialog", { name: "Whisper recipients" });
  const open = async () => {
    await player.getByRole("button", { name: "Whisper recipients", exact: true }).tap();
    await expect(picker).toBeVisible({ timeout: 20_000 });
  };
  const posts: ChatMessage[] = [];
  let guestId: string | undefined;
  async function removeGuest() {
    if (!guestId) return;
    const result = await page.request.get(campaign + "/members");
    const member = (await result.json() as CampaignMember[]).find((row) => row.userId === guestId);
    if (!member) return;
    const removed = await page.request.delete(campaign + "/members/" + member.id, {
      headers: headers(), params: { expectedUpdatedAt: member.updatedAt },
    });
    expect(removed.ok(), await removed.text()).toBe(true);
    guestId = undefined;
  }

  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await tableSeat(page, "gm");
    const invite = await page.request.post(campaign + "/invites", { headers: headers(), data: { email, role: "player" } });
    expect(invite.ok(), await invite.text()).toBe(true);
    const invitation = await invite.json();
    const join = await guest.request.post(tableApi + "/invites/accept", { headers: headers(), data: {
      token: invitation.token, expectedUpdatedAt: invitation.invite.updatedAt, email, displayName, password: "fixture-" + randomUUID(),
    } });
    expect(join.ok(), await join.text()).toBe(true);
    const joined = await join.json();
    guestId = joined.user.id;
    await selectInspectorPanel(page, "Chat");
    await tableSeat(player, "player");
    await player.getByRole("button", { name: "Chat · full screen" }).click();

    await open();
    await picker.getByRole("checkbox", { name: "Demo GM", exact: true }).check();
    await picker.getByRole("checkbox", { name: displayName, exact: true }).check();
    await expect(picker.getByRole("status")).toHaveText("2 selected");
    expect(await picker.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await capture(player, info, "whisper-picker-phone");
    await picker.getByRole("button", { name: "Use recipients" }).tap();
    await expect(picker).toHaveCount(0);
    await expect(player.locator(".chat-draft-status")).toContainText("Whisper to Demo GM, " + displayName);
    await box.fill("/roll 1d6");
    await expect(send).toBeDisabled();
    await box.fill(secret + " [[1d6]]");
    await expect(player.locator(".chat-inline-preview")).toContainText(displayName);
    await expect(player.locator(".chat-inline-preview")).toContainText("Moderators can read");
    expect(await player.evaluate((marker) => JSON.stringify(localStorage).includes(marker), secret)).toBe(false);
    await capture(player, info, "whisper-inline-phone");
    await phone.setOffline(true);
    await expect(player.getByRole("button", { name: "Outbox · Offline" })).toBeVisible();
    await box.press("Control+Enter");
    await player.getByRole("button", { name: "Outbox · 1 queued" }).tap();
    const queued = player.getByRole("dialog", { name: "Table outbox" });
    await expect(queued).toContainText("To Demo GM, " + displayName);
    await expect(queued).toContainText("Inline roll · Whisper");
    await queued.getByRole("button", { name: "Close outbox" }).tap();
    const response = player.waitForResponse((res) => chatRoute(res.url()) && res.request().method() === "POST", { timeout: 20_000 });
    await phone.setOffline(false);
    const posted = await response;
    expect(posted.ok(), await posted.text()).toBe(true);
    const row = await posted.json() as ChatMessage;
    posts.push(row);
    expect(row).toMatchObject({ visibility: "whisper", recipientUserIds: ["usr_demo_gm", guestId], rollId: expect.any(String) });
    await expect(page.locator(".chat-rail-stream article").filter({ hasText: secret })).toHaveCount(1, { timeout: 20_000 });
    const received = await guest.request.get(chat + "?campaignId=camp_demo", {
      headers: joined.token ? { authorization: "Bearer " + joined.token } : {},
    });
    expect(received.ok(), await received.text()).toBe(true);
    expect((await received.json() as ChatMessage[]).filter((item) => item.id === row.id)).toHaveLength(1);
    await expect(box).toHaveValue("");
    await expect(player.locator(".chat-draft-status")).toContainText(displayName);

    const next = "Do not post this " + nonce;
    await box.fill(next);
    await removeGuest();
    await expect(player.locator(".chat-draft-status")).toContainText("no longer has chat access", { timeout: 20_000 });
    await expect(send).toBeDisabled();
    await expect(box).toHaveValue(next);
    await open();
    await expect(picker.getByRole("button", { name: "Use recipients" })).toBeDisabled();
    await picker.getByRole("button", { name: "End whisper" }).tap();
    await expect(picker.getByRole("alert")).toContainText("discards");
    await picker.getByRole("button", { name: "Discard and end" }).tap();
    await expect(box).toHaveValue("");
    await expect(send).toBeDisabled();
    expect(await player.evaluate((marker) => JSON.stringify(localStorage).includes(marker), next)).toBe(false);
    await expect(page.locator(".chat-rail-stream article").filter({ hasText: next })).toHaveCount(0);
  } finally {
    await phone.close();
    await guest.close();
    await removeGuest();
    for (const row of posts) await page.request.delete(chat + "/" + row.id, { headers: headers(), params: { expectedUpdatedAt: row.updatedAt } });
  }
});
