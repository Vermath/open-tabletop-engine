import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { CampaignArchive, Scene } from "../../packages/core/src/types.js";
import { capture } from "../e2e/map-drawing.js";
import { tableApi } from "../e2e/table-seats.js";

test("the anonymous adventure exports a playable campaign without touching a server account", async ({ page, request }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/");
  const enter = page.getByRole("button", { name: "Play the adventure" });
  await expect(enter).toBeVisible();
  const calls: string[] = [];
  page.on("request", req => {
    if (req.url().includes("/api/")) calls.push(req.method() + " " + new URL(req.url()).pathname);
  });
  await enter.click();
  const intro = page.getByRole("region", { name: "Ember key adventure" });
  await intro.getByRole("button", { name: /Mira · Pick/ }).click();
  await intro.getByRole("button", { name: "Move Mira" }).click();
  await expect(intro).toContainText("Pass the sentry");
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const manage = page.getByLabel("Manage workspace panel");
  const name = "Moonlit Trial";
  const editor = manage.getByLabel("Edit campaign name");
  await expect(editor).toHaveValue("The Ember Vault");
  await expect(manage.getByLabel("Edit campaign rules system")).toHaveValue("generic-fantasy");
  await expect(manage.getByRole("button", { name: /Duplicate|Invite|Archive|Delete|Copy from/ })).toHaveCount(0);
  await manage.getByRole("button", { name: /Preferences/ }).click();
  await manage.getByLabel("Profile display name").fill("Private guide");
  await manage.getByRole("button", { name: "Save profile & preferences" }).click();
  await expect(manage.getByText("Preferences saved in this tab.")).toBeVisible();
  await manage.getByRole("button", { name: /^Campaign/ }).click();
  const download = manage.getByRole("button", { name: "Download campaign" });
  await editor.fill(name);
  await expect(download).toBeDisabled();
  await manage.getByRole("button", { name: "Save in this tab" }).click();
  await expect(download).toBeEnabled();
  await expect(page.locator(".dice-table-stage")).toHaveCSS("visibility", "hidden");
  await expect(page.locator(".toast-stack .toast")).toHaveCount(0);
  await capture(page, info, "download-table");
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  expect(file.suggestedFilename()).toBe("Moonlit-Trial.ottx.json");
  const text = await readFile(await file.path(), "utf8");
  expect(text).not.toMatch(/Private guide|demo@example|blob:|http:\/\/127\.0\.0\.1/);
  const archive = JSON.parse(text) as CampaignArchive;
  expect(archive.manifest).toMatchObject({ name, assetFileCount: 6, assetCount: 6 });
  expect(archive.data).toMatchObject({ users: [], members: [], sessions: [], rolls: [], chat: [] });
  expect(archive.data.actors).toHaveLength(5);
  expect(archive.data.tokens.find(row => row.name.includes("Mira"))?.y).toBe(1250);
  await manage.getByRole("button", { name: /^Scenes/ }).click();
  await manage.getByRole("button", { name: "Close", exact: true }).click();
  await expect(intro).toContainText("Pass the sentry");
  expect(calls).toEqual([]);

  // Only the test's separate GM client uploads the user's chosen file.
  const headers = { "x-user-id": "usr_demo_gm" };
  const response = await request.post(tableApi + "/import/campaign", {
    headers: { ...headers, "idempotency-key": randomUUID() },
    data: { archive, regenerateIds: true, mode: "reject_conflicts" },
  });
  expect(response.ok(), (await response.text()).slice(0, 350)).toBe(true);
  const result = await response.json();
  expect(result.assetFiles).toBe(6);
  const [id] = result.importedCampaignIds as string[];
  expect(id).toBeTruthy();
  expect(id).not.toBe(archive.manifest.campaignId);
  const campaign = tableApi + "/campaigns/" + id;
  const restored = await (await request.get(campaign, { headers })).json();
  try {
    expect(restored).toMatchObject({ name, visibility: "private", ownerUserId: "usr_demo_gm" });
    const [scene] = await (await request.get(campaign + "/scenes", { headers })).json() as Scene[];
    const art = archive.files!.find(row => row.assetId === archive.data.scenes[0]!.backgroundAssetId)!;
    expect(scene!.backgroundAssetId).not.toBe(art.assetId);
    const map = await request.get(tableApi + "/assets/" + scene!.backgroundAssetId + "/blob", { headers });
    expect(map.ok()).toBe(true);
    expect("sha256:" + createHash("sha256").update(await map.body()).digest("hex")).toBe(art.checksum);
  } finally {
    const removed = await request.delete(campaign, { headers: { ...headers, "idempotency-key": randomUUID() },
      params: { expectedUpdatedAt: restored.updatedAt } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
});
