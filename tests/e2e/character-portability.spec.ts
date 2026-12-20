import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { routeOnce } from "./route-once.js";
import { tableApi, tableSeat } from "./table-seats.js";

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE === "true") {
    await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
  }
}

async function openImport(page: Page) {
  await page.getByRole("region", { name: "Party", exact: true }).getByRole("button", { name: "Import character", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Import a character" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("a player checks a spreadsheet and passes just the normalized character to the GM", async ({ page }, info) => {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/characters/import")) sent.push(request.postData() ?? "");
  });
  await tableSeat(page, "player");
  const dialog = await openImport(page);
  const csv = 'name,class,level,hp,hp_max,dex,ac,notes\r\n"Elm, the Swift",Ranger,3,32,21,14,22,PRIVATE_FIELD\r\n';
  await dialog.getByLabel("Choose character file").setInputFiles({ name: "elm.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(dialog.getByRole("button", { name: "Review character" })).toBeDisabled();
  expect(sent).toEqual([]);
  await capture(page, info, "player-source");
  await dialog.getByLabel("Confirm lawful character content").check();
  await dialog.getByRole("button", { name: "Review character" }).click();
  await expect(dialog.getByRole("heading", { name: "Elm, the Swift" })).toBeVisible();
  await expect(dialog.getByRole("row", { name: "Armor Class 22 12" })).toBeVisible();
  await expect(dialog.getByRole("row", { name: "Hit points · Current 32 21" })).toBeVisible();
  await expect(dialog.getByText(/1 unrecognized sheet field/)).toBeVisible();
  await expect(dialog.getByLabel("Imported character owner")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Import character" })).toHaveCount(0);
  const download = dialog.getByRole("button", { name: "Download for GM" });
  await expect(download).toBeDisabled();
  await capture(page, info, "player-differences");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await capture(page, info, "phone-check");
  await dialog.getByLabel("Accept sheet changes").check();
  const saving = page.waitForEvent("download");
  await download.click();
  const contents = await readFile(await (await saving).path(), "utf8");
  expect(JSON.parse(contents)).toMatchObject({
    format: "open-tabletop.character", version: 1, systemId: "dnd-5e-srd", name: "Elm, the Swift",
    data: { hp: { current: 21, max: 21 } }, calculated: { armorClass: 12 }
  });
  expect(contents).not.toMatch(/PRIVATE_FIELD|usr_demo|ownerUserId|campaignId/);
  expect(sent).toHaveLength(1);
  expect(sent[0]).not.toMatch(/PRIVATE_FIELD|elm.csv/);
});

test("the GM recovers a lost response, opens the new sheet and reviews the exported file without overwriting it", async ({ page }, info) => {
  test.setTimeout(90_000);
  await tableSeat(page, "gm");
  const name = "Dove " + randomUUID().slice(0, 7);
  const routePattern = /\/characters\/import$/;
  let created: { id: string; updatedAt: string } | undefined;
  try {
    const dialog = await openImport(page);
    const paste = dialog.getByLabel("Or paste JSON or CSV");
    await paste.fill('{"name":');
    await dialog.getByLabel("Confirm lawful character content").check();
    await dialog.getByRole("button", { name: "Review character" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Invalid JSON");
    await expect(paste).toHaveValue('{"name":');
    await paste.fill(JSON.stringify({
      name, level: 2, class: "Fighter", hp: { current: 14, max: 19 }, attributes: { strength: 16, dexterity: 14 },
      items: ["dagger", "unlisted-item"], conditions: ["prone"]
    }));
    await dialog.getByLabel("Confirm lawful character content").check();
    await dialog.getByRole("button", { name: "Review character" }).click();
    await expect(dialog.getByText(/Unknown compendium entry skipped/)).toBeVisible();
    await dialog.getByLabel("Imported character owner").selectOption("usr_demo_player");
    const commit = dialog.getByRole("button", { name: "Import character", exact: true });
    await expect(commit).toBeDisabled();
    await dialog.getByLabel("Accept sheet changes").check();
    await capture(page, info, "gm-review");
    await routeOnce(page, routePattern, async (route) => {
      const response = await route.fetch();
      expect(response.ok(), await response.text()).toBe(true);
      created = (await response.json()).actor;
      await route.abort("failed");
    });
    await commit.click();
    const retry = dialog.getByRole("button", { name: "Retry import" });
    await expect(retry).toBeEnabled();
    await expect(dialog.getByLabel("Imported character owner")).toBeDisabled();
    const response = page.waitForResponse((r) => routePattern.test(r.url()) && r.request().method() === "POST");
    await retry.click();
    const replay = await response;
    expect(replay.headers()["idempotency-replayed"]).toBe("true");
    const result = await replay.json();
    expect(result.actor.id).toBe(created?.id);
    expect(result.actor.ownerUserId).toBe("usr_demo_player");
    await dialog.getByRole("button", { name: "Open character" }).click();
    await expect(page.locator(".actor-identity-copy h2")).toHaveText(name);
    await page.getByRole("tab", { name: "Stats", exact: true }).click();
    const stats = page.getByRole("region", { name: "Actor stats sheet" });
    await stats.getByText("Export character", { exact: true }).click();
    const saving = page.waitForEvent("download");
    await stats.getByRole("button", { name: "Download character JSON" }).click();
    const file = await saving;
    expect(file.suggestedFilename()).toBe(name + ".character.json");
    const buffer = await readFile(await file.path());
    const portable = JSON.parse(buffer.toString());
    expect(portable.items).toMatchObject([{ entryId: "dagger" }]);
    expect(portable).toMatchObject({ name, data: { hp: { current: 14, max: 19 } } });
    expect(buffer.toString()).not.toMatch(/camp_demo|ownerUserId|usr_demo|unlisted-item/);
    await capture(page, info, "gm-export");
    await openImport(page);
    await dialog.getByLabel("Choose character file").setInputFiles({ name: file.suggestedFilename(), mimeType: "application/json", buffer });
    await dialog.getByLabel("Confirm lawful character content").check();
    await dialog.getByRole("button", { name: "Review character" }).click();
    await expect(dialog.getByText("0 changes", { exact: true })).toBeVisible();
    await expect(commit).toBeDisabled();
    await dialog.getByLabel("Confirm duplicate character name").check();
    await expect(commit).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  } finally {
    if (created) {
      const cleanup = await page.request.delete(tableApi + "/actors/" + created.id, {
        headers: { "idempotency-key": randomUUID() }, params: { expectedUpdatedAt: created.updatedAt }
      });
      expect(cleanup.ok(), await cleanup.text()).toBe(true);
    }
  }
});
