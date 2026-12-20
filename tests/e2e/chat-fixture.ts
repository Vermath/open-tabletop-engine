import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { prepareTableSeat, tableApi, temporaryCampaign } from "./table-seats.js";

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
    async post(body: string) {
      await expect(await gm.request.post(messages, {
        headers: headers(), data: { campaignId: campaign.id, body, visibility: "public" },
      })).toBeOK();
    },
  };
}
