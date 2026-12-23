import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { blockNextDraftRemoval } from "./device-drafts.js";
import type { Campaign } from "../../packages/core/src/index.js";
import { routeOnce } from "./route-once.js";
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

test("retrying the destination after a copy or deletion only reads campaign data", async ({ page, request }) => {
  const created = await request.post(tableApi + "/campaigns", {
    headers: change(), data: { name: "Crossing " + randomUUID().slice(0, 8), defaultSystemId: "dnd-5e-srd" },
  });
  await expect(created).toBeOK();
  const original: Campaign = await created.json();
  const copyName = original.name + " Copy";
  const cleanup = new Set([original.id]);
  const writes: string[] = [];
  const retry = page.getByRole("button", { name: "Retry campaign load" });
  const failNextDestination = (current: string) => routeOnce(page, url => {
    const path = url.pathname;
    return /^\/api\/v1\/campaigns\/[^/]+\/snapshot$/.test(path) && path !== "/api/v1/campaigns/" + current + "/snapshot";
  }, route => route.fulfill({ status: 503, json: { error: "Interrupted read" } }));
  try {
    const editor = await settings(page, original);
    page.on("request", req => {
      const { pathname } = new URL(req.url());
      if (req.method() === "POST" && pathname.endsWith("/duplicate")) writes.push("copy");
      if (req.method() === "DELETE" && /^\/api\/v1\/campaigns\/[^/]+$/.test(pathname)) writes.push("delete");
    });
    await page.getByText("Duplicate campaign", { exact: true }).click();
    await page.getByLabel("Duplicate campaign name").fill(copyName);
    await failNextDestination(original.id);
    const result = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/duplicate"));
    await page.getByRole("button", { name: "Duplicate and open copy" }).click();
    const copied = await result;
    expect(copied.status()).toBe(201);
    const { campaign: copy } = await copied.json() as { campaign: Campaign };
    cleanup.add(copy.id);
    await expect(retry).toBeVisible();
    await expect(page.getByRole("status")).toContainText(copyName + " was duplicated.");
    await expect(editor.name).toHaveCount(0);
    await retry.click();
    await expectCurrentCampaign(page, copyName);
    await expect(editor.name).toHaveValue(copyName);
    expect(writes).toEqual(["copy"]);

    await failNextDestination(copy.id);
    await page.locator("details.campaign-delete > summary").click();
    await page.getByLabel("Confirm campaign delete").fill(copyName);
    await page.getByRole("button", { name: "Delete Campaign", exact: true }).click();
    await expect(retry).toBeVisible();
    await expect(page.getByRole("status")).toContainText(copyName + " was deleted.");
    await expect(editor.name).toHaveCount(0);
    await retry.click();
    await expect(page.getByLabel("Current campaign", { exact: true })).toBeVisible();
    await expect(editor.name).not.toHaveValue(copyName);
    expect(writes).toEqual(["copy", "delete"]);
    const list = await request.get(tableApi + "/campaigns", { headers: gm });
    await expect(list).toBeOK();
    const campaigns = await list.json() as Campaign[];
    expect(campaigns.some(row => row.id === original.id)).toBe(true);
    expect(campaigns.some(row => row.id === copy.id || row.name === copyName)).toBe(false);
    cleanup.delete(copy.id);
  } finally {
    for (const id of cleanup) {
      const url = tableApi + "/campaigns/" + id;
      const current = await request.get(url, { headers: gm });
      if (current.ok()) await expect(await request.delete(url, { headers: change(), params: { expectedUpdatedAt: (await current.json()).updatedAt } })).toBeOK();
    }
  }
});
