import { expect, test } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { draftContains, withPendingSnapshot } from "./pending-snapshot.js";
import { expectEmberTable, tableApi, tableSeat } from "./table-seats.js";

test("a GM resumes pasted content locally and keeps later work when a preview arrives", async ({ page }) => {
  test.slow();
  const drawer = page.locator("details.content-import-drawer");
  const name = drawer.getByLabel("Content import name");
  const body = drawer.getByLabel("Content import body");
  const url = drawer.getByLabel("Adapter source URL");
  const pending = drawer.getByLabel("Pending import entities");
  const lantern = "Blue lantern " + Date.now().toString(36);
  const writes: string[] = [];
  const preview = /\/content-imports\/preview$/;
  page.on("request", (request) => {
    if (preview.test(request.url()) && request.method() === "POST") writes.push(request.postData() ?? "");
  });
  async function openDrawer() {
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await selectInspectorPanel(page, "Assets");
    if (!await drawer.evaluate((node) => (node as HTMLDetailsElement).open)) await drawer.locator("summary").click();
  }
  await tableSeat(page, "gm");
  await openDrawer();
  await name.fill(lantern);
  await body.fill("Only lights in darkness");
  await drawer.getByRole("button", { name: "Add Entity" }).click();
  await url.fill("https://example.test/do-not-store");
  await name.fill("Harbor guide");
  await body.fill("Boats leave at dusk");
  await expect(drawer.getByText("Draft saved on this device.")).toBeVisible();
  expect(await page.evaluate(() => Object.values(localStorage).some((text) => text.includes("do-not-store")))).toBe(false);
  await page.reload();
  await expectEmberTable(page);
  await openDrawer();
  await expect(pending).toContainText(lantern);
  await expect(body).toHaveValue("Boats leave at dusk");
  await expect(url).toHaveValue("");
  expect(writes).toHaveLength(0);

  let resume!: () => void;
  const hold = new Promise<void>((resolve) => { resume = resolve; });
  await page.route(preview, async (route) => { await hold; await route.continue(); });
  const submit = drawer.getByRole("button", { name: "Preview Batch" });
  const stored = (text: string) => draftContains(page, "content-import", text);
  await withPendingSnapshot(page, tableApi + "/campaigns/camp_demo/content-imports/preview", async () => {
    try {
      await submit.click();
      await expect.poll(() => writes.length).toBe(1);
      await body.fill("Updated tide chart");
      expect(await stored(lantern)).toBe(true);
    } finally { resume(); }
  }, async () => {
    await expect.poll(() => stored(lantern)).toBe(false);
    expect(await stored("Updated tide chart")).toBe(true);
    await expect(submit).toBeDisabled();
  });
  const batch = drawer.locator(".content-import-report").filter({ hasText: lantern });
  await expect(batch).toBeVisible();
  await expect(pending).toHaveCount(0);
  await expect(body).toHaveValue("Updated tide chart");
  expect(writes[0]).toContain("Boats leave at dusk");
  expect(writes[0]).not.toContain("Updated tide chart");
  await batch.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(batch).toHaveCount(0);
  await page.reload();
  await expectEmberTable(page);
  await openDrawer();
  await expect(body).toHaveValue("Updated tide chart");
  expect(writes).toHaveLength(1);
});
