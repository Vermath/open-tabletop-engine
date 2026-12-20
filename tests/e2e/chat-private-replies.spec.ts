import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { ChatMessage } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { capture } from "./map-drawing.js";
import { tableApi, tableRoute, tableSeat } from "./table-seats.js";

const url = tableApi + "/chat/messages";
const chatRequest = tableRoute(url);
const composer = (seat: Page) => seat.getByRole("textbox", { name: "Chat message", exact: true });
const draft = (seat: Page) => seat.getByRole("status", { name: "Chat reply target" });
const message = (seat: Page, body: string) => seat.locator(".chat-rail-stream article").filter({
  has: seat.locator(".chat-body").filter({ hasText: body }),
});
const reply = (seat: Page, body: string) => message(seat, body).getByRole("button", { name: /^Reply to message/ });

test("a GM replies to a player privately and the phone keeps that audience through an offline retry and deletion", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const phone = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! },
    viewport: { width: 390, height: 844 }, reducedMotion: "reduce", hasTouch: true });
  const player = await phone.newPage();
  const note = "I know the guard " + randomUUID().slice(0, 6);
  const answer = "The guard recognizes you " + randomUUID().slice(0, 6);
  const secret = "I sign the warning " + randomUUID().slice(0, 6);
  const posts: ChatMessage[] = [];
  const sent = async (seat: Page, send: () => Promise<unknown>) => {
    const received = seat.waitForResponse((res) => chatRequest(res.url()) && res.request().method() === "POST", { timeout: 20_000 });
    await send();
    const response = await received;
    expect(response.ok(), await response.text()).toBe(true);
    const result = await response.json() as ChatMessage;
    posts.push(result);
    return result;
  };
  const remove = (row: ChatMessage) => page.request.delete(url + "/" + row.id, {
    headers: { "idempotency-key": randomUUID() }, params: { expectedUpdatedAt: row.updatedAt },
  });
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    await selectInspectorPanel(page, "Chat");
    await player.getByRole("button", { name: "Chat · full screen" }).click();
    await composer(player).fill("/gm " + note);
    const root = await sent(player, () => composer(player).press("Enter"));
    await reply(page, note).click();
    await expect(draft(page)).toContainText("Whisper to Demo Player");
    await expect(draft(page)).toContainText("Moderators can read");
    await composer(page).fill("/roll 1d20");
    await expect(page.getByRole("button", { name: "Send chat command" })).toBeDisabled();
    await composer(page).fill(answer);
    await capture(page, info, "private-reply");
    const direct = await sent(page, () => composer(page).press("Enter"));
    expect(direct).toMatchObject({ visibility: "whisper", recipientUserIds: ["usr_demo_player"], replyToMessageId: root.id });
    await reply(player, answer).click();
    await expect(draft(player)).toContainText("Whisper to Demo GM");
    await composer(player).fill(secret);
    await draft(player).getByRole("button", { name: "Clear", exact: true }).tap();
    await expect(draft(player)).toContainText("could make your draft public");
    await draft(player).getByRole("button", { name: "Keep reply" }).tap();
    await expect(composer(player)).toHaveValue(secret);
    const showDice = player.getByRole("button", { name: "Show dice", exact: true });
    await expect(showDice).toBeVisible();
    expect(await player.getByLabel("Chat messages").evaluate((node) => node.clientHeight)).toBeGreaterThan(230);
    await capture(player, info, "phone-private-reply");
    await showDice.tap();
    await expect(draft(player)).toContainText("Whisper to Demo GM");
    await expect(composer(player)).toHaveValue(secret);
    await expect(player.getByRole("textbox", { name: "Dice formula" })).toBeInViewport();
    await player.getByRole("button", { name: "Hide dice", exact: true }).tap();
    await phone.setOffline(true);
    await expect(player.getByRole("button", { name: "Outbox · Offline" })).toBeVisible();
    await composer(player).press("Enter");
    await player.getByRole("button", { name: "Outbox · 1 queued" }).click();
    await expect(player.getByRole("dialog", { name: "Table outbox" })).toContainText("Message · Whisper");
    await player.getByRole("button", { name: "Close outbox" }).click();
    const queued = await sent(player, () => phone.setOffline(false));
    expect(queued).toMatchObject({ visibility: "whisper", recipientUserIds: ["usr_demo_gm"], replyToMessageId: direct.id });
    await expect(message(page, secret)).toHaveCount(1);
    await reply(page, secret).click();
    await composer(page).fill("A private follow-up");
    const deleted = await remove(queued);
    expect(deleted.ok(), await deleted.text()).toBe(true);
    posts.pop();
    await expect(draft(page)).toContainText("original message is unavailable");
    await expect(draft(page)).not.toContainText(secret);
    await expect(page.getByRole("button", { name: "Send chat command" })).toBeDisabled();
    await composer(page).press("Enter");
    await expect(composer(page)).toHaveValue("A private follow-up");
  } finally {
    await phone.close();
    for (const row of posts.reverse()) await remove(row);
  }
});
