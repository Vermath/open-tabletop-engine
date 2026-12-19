import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { CampaignSearchResult, ChatMessage } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, prepareTableSeat, tableApi, temporaryCampaign } from "./table-seats.js";

test("an open player search hides a deleted whisper before the replacement results arrive", async ({ page, browser }) => {
  test.setTimeout(75_000);
  const query = "Lantern" + randomUUID().slice(0, 8);
  const name = "Harbor search " + query;
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  const player = await browser.newPage();
  const headers = () => ({ "idempotency-key": randomUUID() });
  const messages = tableApi + "/chat/messages";
  async function post(body: string, visibility: "public" | "whisper") {
    const response = await page.request.post(messages, {
      headers: headers(), data: {
        campaignId: campaign.id, body, visibility,
        recipientUserIds: visibility === "whisper" ? ["usr_demo_player"] : [],
      },
    });
    await expect(response).toBeOK();
    return await response.json() as ChatMessage;
  }

  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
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

    const kept = await post(query + " marks the harbor.", "public");
    const secret = await post(query + " hides the key.", "whisper");
    await player.goto(campaign.live);
    await expectCurrentCampaign(player, name);
    await expect(player.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await selectInspectorPanel(player, "Search");
    const search = player.getByRole("region", { name: "Campaign Search" });
    const input = search.getByRole("textbox", { name: "Search this campaign" });
    const results = search.getByRole("list", { name: "Campaign search results" });
    await search.getByRole("combobox", { name: "Campaign search record type" }).selectOption("chat");
    await input.fill(query);
    await expect(results.getByText(kept.body, { exact: true })).toBeVisible();
    await expect(results.getByText(secret.body, { exact: true })).toBeVisible();

    // Block every replacement for this query, including retries, so a quick
    // second read cannot hide a stale snippet and accidentally pass the test.
    const path = new URL(campaign.url).pathname + "/search";
    let replacementIds: string[] | undefined;
    await player.route(url => url.pathname === path && url.searchParams.get("q") === query, async route => {
      if (route.request().method() !== "GET") return route.continue();
      const response = await route.fetch();
      await expect(response).toBeOK();
      replacementIds = (await response.json() as CampaignSearchResult[]).map(result => result.id);
      await hold;
      await route.fulfill({ response });
    });
    await expect(await page.request.delete(messages + "/" + secret.id, {
      headers: headers(), params: { expectedUpdatedAt: secret.updatedAt },
    })).toBeOK();
    await expect.poll(() => replacementIds, { timeout: 15_000 }).toEqual([kept.id]);
    await expect(results).toHaveAttribute("aria-busy", "true");
    await expect(search).not.toContainText(secret.body);
    await expect(input).toHaveValue(query);

    release();
    await expect(results).toHaveAttribute("aria-busy", "false");
    await expect(results.getByRole("listitem")).toHaveCount(1);
    await expect(results.getByText(kept.body, { exact: true })).toBeVisible();
    await expect(search).not.toContainText(secret.body);
    await expect(input).toHaveValue(query);
  } finally {
    release();
    await player.unrouteAll({ behavior: "wait" });
    await player.close();
    await campaign.remove();
  }
});
