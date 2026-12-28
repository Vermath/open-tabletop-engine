import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { ChatMessage } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, prepareTableSeat, tableApi, temporaryCampaign } from "./table-seats.js";

export async function temporaryChat(gm: Page, name: string) {
  const campaign = await temporaryCampaign(gm, name, "dnd-5e-srd");
  const headers = () => ({ "idempotency-key": randomUUID() });
  const messages = tableApi + "/chat/messages";
  return {
    ...campaign,
    async invitePlayer(player: Page) {
      await prepareTableSeat(player, "player");
      const invite = await gm.request.post(campaign.url + "/invites", {
        data: { email: "player@example.test", role: "player" }, headers: headers(),
      });
      await expect(invite).toBeOK();
      const { token, invite: invitation } = await invite.json();
      await expect(await player.request.post(tableApi + "/invites/accept", {
        data: { token, expectedUpdatedAt: invitation.updatedAt }, headers: headers(),
      })).toBeOK();
    },
    async post(body: string, visibility: "public" | "whisper" | "gm_only" = "public", options?: { inlineRoll: true }) {
      const response = await gm.request.post(messages, {
        headers: headers(), data: {
          campaignId: campaign.id, body, visibility, inlineRoll: options?.inlineRoll,
          recipientUserIds: visibility === "whisper" ? ["usr_demo_player"] : [],
        },
      });
      await expect(response).toBeOK();
      const message = await response.json() as ChatMessage;
      expect(message.visibility).toBe(visibility);
      if (options?.inlineRoll) expect(message.rollId).toEqual(expect.any(String));
      return message;
    },
    async openPanel(seat: Page, panel: "Chat" | "Search") {
      await seat.goto(campaign.live);
      await expectCurrentCampaign(seat, name);
      await expect(seat.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
      await selectInspectorPanel(seat, panel);
    },
    async recall(message: ChatMessage) {
      await expect(await gm.request.delete(messages + "/" + message.id, {
        headers: headers(), params: { expectedUpdatedAt: message.updatedAt },
      })).toBeOK();
    },
  };
}
