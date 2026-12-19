import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { CampaignArchive, Scene } from "../../packages/core/src/types.js";
import { capture } from "../e2e/map-drawing.js";
import { tableApi } from "../e2e/table-seats.js";

test("the anonymous adventure exports a playable campaign without touching a server account", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/");
  const enter = page.getByRole("button", { name: "Play the adventure" });
  await expect(enter).toBeVisible();
  const calls: string[] = [];
  page.on("request", req => {
    if (req.url().includes("/api/")) calls.push(req.method() + " " + new URL(req.url()).pathname);
  });
  page.on("websocket", socket => {
    const path = new URL(socket.url()).pathname;
    if (path.startsWith("/api/")) calls.push("WS " + path);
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
  const size = manage.getByRole("combobox", { name: "Text size", exact: true });
  await expect(size).toHaveAccessibleDescription("Applies in this tab until you leave the demo or reload.");
  await size.selectOption("larger");
  await expect(page.locator("html")).toHaveAttribute("data-text-size", "larger");

  const profile = manage.locator("form").filter({ has: page.getByLabel("Profile display name") });
  await expect(profile.getByRole("checkbox", { name: "Sync play preferences across devices" })).toHaveCount(0);
  await profile.getByLabel("Profile display name").fill("Private guide");
  await profile.getByRole("button", { name: "Save profile & preferences" }).click();
  await expect(profile.getByRole("status")).toHaveText("Preferences updated in this tab");
  await expect(profile.getByLabel("Profile display name")).toHaveValue("Private guide");
  await expect(page.locator("html")).toHaveAttribute("data-text-size", "larger");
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

  // A new GM must be able to use the download without creating a throwaway campaign.
  await page.getByRole("button", { name: "Exit", exact: true }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-text-size");
  await page.getByRole("group", { name: "Account mode" }).getByRole("button", { name: "Register" }).click();
  await page.getByLabel("Register email").fill("vault-" + randomUUID() + "@example.test");
  await page.getByLabel("Register display name").fill("New GM");
  await page.getByLabel("Register password").fill(randomUUID());
  const registration = page.waitForResponse(res => res.url().endsWith("/auth/register") && res.request().method() === "POST");
  await page.locator("form").getByRole("button", { name: "Register" }).click();
  const { user } = await (await registration).json();
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  await manage.locator(".manage-category-button").filter({ hasText: "Campaign" }).click();
  await expect(manage.getByText("Bring an existing campaign")).toBeVisible();
  await expect(manage.getByRole("button", { name: "Choose archive to review" })).toBeInViewport();
  await capture(page, info, "first-setup");
  const waitForImport = () => page.waitForResponse(res => res.url().endsWith("/import/campaign") && res.request().method() === "POST");
  const review = waitForImport();
  await manage.locator("#import-file").setInputFiles({ name: file.suggestedFilename(), mimeType: "application/json", buffer: Buffer.from(text) });
  expect((await (await review).json()).dryRun).toBe(true);
  const dialog = page.getByRole("dialog", { name: "Review archive import" });
  await expect(dialog).toContainText("New independent campaign");
  await expect(dialog.getByLabel("New campaign name")).toHaveValue(name);
  await capture(page, info, "first-import");
  const apply = waitForImport();
  await dialog.getByRole("button", { name: "Apply reviewed import" }).click();
  const response = await apply;
  expect(response.ok(), (await response.text()).slice(0, 350)).toBe(true);
  const result = await response.json();
  expect(result.assetFiles).toBe(6);
  const [id] = result.importedCampaignIds as string[];
  expect(id).toBeTruthy();
  expect(id).not.toBe(archive.manifest.campaignId);
  const campaign = tableApi + "/campaigns/" + id;
  const request = page.request;
  const restored = await (await request.get(campaign)).json();
  try {
    expect(restored).toMatchObject({ name, visibility: "private", ownerUserId: user.id });
    await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText(name);
    await expect(page.getByRole("button", { name: "Live Table", exact: true })).toHaveAttribute("aria-pressed", "true");
    const board = page.locator(".scene-board");
    await expect(board.locator(".token-image")).toHaveCount(5);
    await expect.poll(() => board.locator(".scene-map, .token-image").evaluateAll((images: HTMLImageElement[]) =>
      images.filter(image => image.complete && image.naturalWidth > 0).length)).toBe(6);
    expect(calls.filter(path => path.endsWith("/delivery-url"))).toEqual([]);
    await capture(page, info, "imported-map");
    const [scene] = await (await request.get(campaign + "/scenes")).json() as Scene[];
    const art = archive.files!.find(row => row.assetId === archive.data.scenes[0]!.backgroundAssetId)!;
    expect(scene!.backgroundAssetId).not.toBe(art.assetId);
    const map = await request.get(tableApi + "/assets/" + scene!.backgroundAssetId + "/blob");
    expect(map.ok()).toBe(true);
    expect("sha256:" + createHash("sha256").update(await map.body()).digest("hex")).toBe(art.checksum);
  } finally {
    const removed = await request.delete(campaign, { headers: { "idempotency-key": randomUUID() },
      params: { expectedUpdatedAt: restored.updatedAt } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
});
