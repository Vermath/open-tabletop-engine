import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { ChatMessage, DiceRoll } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, prepareTableSeat, tableApi, temporaryCampaign } from "./table-seats.js";

test("deleting a whispered inline roll removes its result from the recipient’s open table", async ({ page, browser }) => {
  test.setTimeout(75_000);
  const name = "Midnight watch " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  const player = await browser.newPage();
  const headers = () => ({ "idempotency-key": randomUUID() });
  const messages = tableApi + "/chat/messages";
  async function post(body: string, visibility: "public" | "whisper") {
    const response = await page.request.post(messages, {
      headers: headers(), data: {
        campaignId: campaign.id, body, inlineRoll: true, visibility,
        recipientUserIds: visibility === "whisper" ? ["usr_demo_player"] : [],
      },
    });
    await expect(response).toBeOK();
    const message = await response.json() as ChatMessage;
    expect(message).toMatchObject({ visibility, rollId: expect.any(String) });
    return message;
  }
  try {
    await prepareTableSeat(player, "player");
    const invite = await page.request.post(campaign.url + "/invites", {
      data: { email: "player@example.test", role: "player" }, headers: headers(),
    });
    await expect(invite).toBeOK();
    const { token, invite: invitation } = await invite.json();
    await expect(await player.request.post(tableApi + "/invites/accept", {
      data: { token, expectedUpdatedAt: invitation.updatedAt }, headers: headers(),
    })).toBeOK();

    const shared = await post("The bell rings [[1d6]] times.", "public");
    const secret = await post("The spy has [[1d8]] keys.", "whisper");
    await player.goto(campaign.live);
    await expectCurrentCampaign(player, name);
    await expect(player.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await selectInspectorPanel(player, "Chat");
    const stream = player.getByRole("region", { name: "Chat messages", exact: true });
    const card = stream.locator(".chat-roll-card").filter({ hasText: secret.body });
    await expect(stream.locator(".chat-inline-result").filter({ hasText: shared.body })).toHaveCount(1);
    await card.locator(".chat-roll-summary").click();
    await card.getByRole("button", { name: "Replay recorded roll" }).click();
    await expect(card).toContainText("Replay matched total");

    // Only the whisper granted this player access. Observe the live client's
    // own reconciliation rather than issuing a fresh snapshot request here.
    const path = new URL(campaign.url).pathname + "/snapshot";
    const [refresh, deleted] = await Promise.all([
      player.waitForResponse(response => new URL(response.url()).pathname === path &&
        response.request().method() === "GET", { timeout: 15_000 }),
      page.request.delete(messages + "/" + secret.id, {
        headers: headers(), params: { expectedUpdatedAt: secret.updatedAt },
      }),
    ]);
    await expect(deleted).toBeOK();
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
