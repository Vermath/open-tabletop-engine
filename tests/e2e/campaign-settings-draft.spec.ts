import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { blockNextDraftRemoval } from "./device-drafts.js";
import type { Campaign } from "../../packages/core/src/index.js";
import { expectCurrentCampaign, prepareTableSeat, tableApi } from "./table-seats.js";

const gm = { "x-user-id": "usr_demo_gm" };
const change = () => ({ ...gm, "idempotency-key": randomUUID() });

async function settings(page: Page, campaign: Campaign) {
  await prepareTableSeat(page, "gm");
  await page.goto("/#/c/" + campaign.id + "/live");
  await expectCurrentCampaign(page, campaign.name);
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await panel.getByRole("navigation", { name: "Manage sections" }).getByRole("button", { name: /^Campaign\b/ }).click();
  return {
    name: panel.getByLabel("Edit campaign name"),
    description: panel.getByLabel("Edit campaign description"),
    visibility: panel.getByLabel("Edit campaign visibility"),
    save: panel.getByRole("button", { name: "Save Campaign", exact: true }),
    keep: panel.getByRole("button", { name: "Keep my text" }),
  };
}

test("two browsers keep unpublished campaign text separate and review a remote change before saving", async ({ page, request, browser, baseURL }) => {
  test.setTimeout(110_000);
  const created = await request.post(tableApi + "/campaigns", {
    headers: change(), data: { name: "Dusk " + randomUUID().slice(0, 8), defaultSystemId: "dnd-5e-srd", starterContent: true },
  });
  await expect(created).toBeOK();
  const campaign = await created.json() as Campaign;
  const url = tableApi + "/campaigns/" + campaign.id;
  const read = async () => await (await request.get(url, { headers: gm })).json() as Campaign;
  const remote = await browser.newPage({ baseURL });
  const saved = (client: Page) => client.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith("/campaigns/" + campaign.id));
  const draftOnDevice = () => page.evaluate(id => Object.keys(localStorage).some(key =>
    key.includes("otte:draft:campaign-settings:v1:") && key.includes(id)), campaign.id);
  try {
    const name = campaign.name + " at the crossing";
    const description = "The last ferry departs before sundown.";
    const first = await settings(page, campaign);
    await first.name.fill(name);
    await first.visibility.selectOption(campaign.visibility === "public" ? "private" : "public");
    await expect.poll(draftOnDevice).toBe(true);

    const second = await settings(remote, campaign);
    await expect(second.name).toHaveValue(campaign.name);
    await second.description.fill(description);
    const [updated] = await Promise.all([saved(remote), second.save.click()]);
    expect(updated.ok()).toBe(true);
    await page.reload();
    await expectCurrentCampaign(page, campaign.name);
    await expect(first.name).toHaveValue(name);
    await expect(first.description).toHaveValue(description);
    await expect(first.visibility).toHaveValue(campaign.visibility);
    await expect(first.save).toBeDisabled();
    await blockNextDraftRemoval(page, "campaign-settings");
    await page.getByRole("button", { name: "Discard draft and load latest" }).click();
    await expect(page.getByText(/Couldn’t remove the draft from this device/)).toBeVisible();
    await expect(first.name).toHaveValue(name);
    await expect(first.save).toBeDisabled();
    await first.keep.click();
    await expect(first.save).toBeEnabled();
    expect((await read()).name).toBe(campaign.name);

    const [submitted] = await Promise.all([saved(page), first.save.click()]);
    expect(submitted.ok()).toBe(true);
    expect(submitted.request().postDataJSON()).toEqual({ name, expectedUpdatedAt: (await updated.json()).updatedAt });
    await expect.poll(draftOnDevice).toBe(false);
    expect(await read()).toMatchObject({ name, description, visibility: campaign.visibility });
  } finally {
    await remote.close();
    await expect(await request.delete(url, { headers: change(), params: { expectedUpdatedAt: (await read()).updatedAt } })).toBeOK();
  }
});
