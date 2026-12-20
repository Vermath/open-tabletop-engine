import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi, tableSeat } from "./table-seats.js";

test("chat follows the live tail, leaves a reader in history and resumes after a jump", async ({ page }) => {
  test.setTimeout(75_000);
  const records: { id: string; updatedAt: string }[] = [];
  const stream = page.getByRole("region", { name: "Chat messages", exact: true });
  const headers = () => ({ "idempotency-key": "scroll:" + randomUUID() });
  const send = async (body: string) => {
    const response = await page.request.post(tableApi + "/chat/messages", {
      headers: headers(), data: { campaignId: "camp_demo", body, visibility: "public" },
    });
    expect(response.ok(), await response.text()).toBe(true);
    records.push(await response.json());
    const row = stream.locator(".chat-body").filter({ hasText: body });
    await expect(row).toHaveCount(1);
    return row;
  };
  await tableSeat(page, "gm");
  await selectInspectorPanel(page, "Chat");
  const id = randomUUID().slice(0, 8);
  try {
    await send("A long expedition log " + id + ". " + "The path winds along the river. ".repeat(44).trim());
    const first = await send("Arrival " + id);
    await expect(first).toBeInViewport({ ratio: 0.95 });
    await stream.evaluate((element) => { element.scrollTop = 0; });
    await expect(first).not.toBeInViewport();
    const next = await send("From the lookout " + id);
    await expect(next).not.toBeInViewport();
    await page.getByRole("button", { name: /1 new message - jump to latest/i }).click();
    await expect(next).toBeInViewport({ ratio: 0.95 });
    await expect(await send("Returning home " + id)).toBeInViewport({ ratio: 0.95 });
    await expect(page.getByRole("button", { name: /jump to latest/i })).toHaveCount(0);
  } finally {
    for (const { id, updatedAt } of records) {
      const result = await page.request.delete(tableApi + "/chat/messages/" + id, {
        headers: headers(), params: { expectedUpdatedAt: updatedAt },
      });
      expect(result.ok(), await result.text()).toBe(true);
    }
  }
});
