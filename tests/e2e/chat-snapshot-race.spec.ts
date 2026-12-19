import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { ChatMessage, RollableTable } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableApi, temporaryCampaign } from "./table-seats.js";

test("a slow campaign refresh cannot restore a message deleted over the live connection", async ({ page }) => {
  test.setTimeout(75_000);
  const suffix = randomUUID().slice(0, 8);
  const name = "Harbor " + suffix;
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  const headers = () => ({ "idempotency-key": randomUUID() });
  const endpoint = tableApi + "/chat/messages";
  async function post(body: string) {
    const response = await page.request.post(endpoint, {
      headers: headers(), data: { campaignId: campaign.id, body, visibility: "public" },
    });
    await expect(response).toBeOK();
    return await response.json() as ChatMessage;
  }
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  try {
    const kept = await post("The docks are open " + suffix);
    const removed = await post("The hidden route " + suffix);
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await selectInspectorPanel(page, "Chat");
    const stream = page.getByRole("region", { name: "Chat messages", exact: true });
    const survivor = stream.getByRole("article").filter({ hasText: kept.body });
    const deleted = stream.getByRole("article").filter({ hasText: removed.body });
    await expect(survivor).toHaveCount(1);
    await expect(deleted).toHaveCount(1);

    // Only a campaign refresh can populate the new table option. Delay the
    // real response after the host has read both messages from storage.
    const table = "Harbor rumors " + suffix;
    const option = page.locator("details.rollable-tables option", { hasText: table });
    let captured: { chat: ChatMessage[]; rollableTables: RollableTable[] } | undefined;
    await page.route("**/api/v1/campaigns/" + campaign.id + "/snapshot*", async route => {
      const response = await route.fetch();
      await expect(response).toBeOK();
      captured = await response.json();
      await hold;
      await route.fulfill({ response });
    }, { times: 1 });
    await expect(await page.request.post(campaign.url + "/rollable-tables", {
      headers: headers(), data: { name: table, visibility: "public", category: "rumor", entries: [{ text: "Fog", weight: 1 }] },
    })).toBeOK();
    await expect.poll(() => captured?.rollableTables.map(row => row.name), { timeout: 15_000 }).toContain(table);
    expect(captured!.chat.map(row => row.id)).toEqual(expect.arrayContaining([kept.id, removed.id]));
    const articleId = await deleted.getAttribute("id");
    expect(articleId).toBeTruthy();
    await expect(await page.request.delete(endpoint + "/" + removed.id, {
      headers: headers(), params: { expectedUpdatedAt: removed.updatedAt },
    })).toBeOK();
    await expect(deleted).toHaveCount(0);
    await expect(survivor).toHaveCount(1);
    await expect(option).toHaveCount(0);

    // Checking only the eventual row count would miss a stale render followed
    // by a corrective read. Watch the removed article through reconciliation.
    const watch = await page.evaluateHandle(id => {
      let restored = false;
      const observer = new MutationObserver(() => { restored ||= !!document.getElementById(id); });
      observer.observe(document.body, { childList: true, subtree: true });
      return () => { observer.disconnect(); return restored; };
    }, articleId!);
    release();
    await expect(option).toHaveCount(1, { timeout: 15_000 });
    await expect(deleted).toHaveCount(0);
    await expect(survivor).toHaveCount(1);
    expect(await watch.evaluate(stop => stop())).toBe(false);
    await watch.dispose();
  } finally {
    release();
    await campaign.remove();
  }
});
