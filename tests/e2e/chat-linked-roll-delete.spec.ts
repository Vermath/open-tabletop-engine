import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { ChatMessage, DiceRoll } from "../../packages/core/src/types.js";
import { temporaryChat } from "./chat-fixture.js";

test("deleting a whispered inline roll removes its result from the recipient’s open table", async ({ page, browser }) => {
  test.setTimeout(75_000);
  const campaign = await temporaryChat(page, "Midnight watch " + randomUUID().slice(0, 8));
  const player = await browser.newPage();
  try {
    await campaign.invitePlayer(player);
    const shared = await campaign.post("The bell rings [[1d6]] times.", "public", { inlineRoll: true });
    const secret = await campaign.post("The spy has [[1d8]] keys.", "whisper", { inlineRoll: true });
    await campaign.openPanel(player, "Chat");
    const stream = player.getByRole("region", { name: "Chat messages", exact: true });
    const card = stream.locator(".chat-roll-card").filter({ hasText: secret.body });
    await expect(stream.locator(".chat-inline-result").filter({ hasText: shared.body })).toHaveCount(1);
    await card.locator(".chat-roll-summary").click();
    await card.getByRole("button", { name: "Replay recorded roll" }).click();
    await expect(card).toContainText("Replay matched total");

    // Only the whisper granted this player access. Observe the live client's
    // own reconciliation rather than issuing a fresh snapshot request here.
    const path = new URL(campaign.url).pathname + "/snapshot";
    const [refresh] = await Promise.all([
      player.waitForResponse(response => new URL(response.url()).pathname === path &&
        response.request().method() === "GET", { timeout: 15_000 }),
      campaign.recall(secret),
    ]);
    expect(refresh.ok()).toBe(true);
    const { chat, rolls } = await refresh.json() as { chat: ChatMessage[]; rolls: DiceRoll[] };
    expect(chat.some(message => message.id === secret.id)).toBe(false);
    expect(rolls.some(roll => roll.id === secret.rollId)).toBe(false);
    expect(rolls.filter(roll => roll.id === shared.rollId)).toHaveLength(1);
    await expect(stream).not.toContainText(secret.body);
    await expect(stream.locator(".chat-inline-result").filter({ hasText: shared.body })).toHaveCount(1);
    const proof = campaign.url + "/rolls/" + secret.rollId + "/verify";
    expect((await player.request.get(proof)).status()).toBe(404);
    await expect(await page.request.get(proof)).toBeOK();
  } finally {
    await player.close();
    await campaign.remove();
  }
});
