import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { CampaignSearchResult } from "../../packages/core/src/types.js";
import { temporaryChat } from "./chat-fixture.js";

test("an open player search hides a deleted whisper before the replacement results arrive", async ({ page, browser }) => {
  test.setTimeout(75_000);
  const query = "Lantern" + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(page, "Harbor search " + query);
  const player = await browser.newPage();
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  try {
    await campaign.invitePlayer(player);
    const kept = await campaign.post(query + " marks the harbor.", "public");
    const secret = await campaign.post(query + " hides the key.", "whisper");
    await campaign.openPanel(player, "Search");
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
    await campaign.recall(secret);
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
