import { randomUUID } from "node:crypto";
import { expect, test, type Page, type Request, type TestInfo } from "@playwright/test";
import { tableApi, tableSeat } from "./table-seats.js";

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE !== "true") return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath("archive-review-" + name + ".png"), animations: "disabled" });
}

const key = () => ({ "idempotency-key": randomUUID() });
const archiveInput = (archive: object) => ({
  name: "wind.ottx.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(archive)),
});

test("a GM reviews a full campaign copy, recovers a lost confirmation and rechecks stale records", async ({ page }, info) => {
  test.setTimeout(95_000);
  await page.setViewportSize({ width: 1366, height: 850 });
  await tableSeat(page, "gm");
  const original = tableApi + "/campaigns/camp_demo";
  const source = await (await page.request.get(original + "/export")).json();
  expect(source.manifest.campaignId).toBe("camp_demo");
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await panel.locator(".manage-category-button", { hasText: "Archives" }).click();
  const input = page.getByLabel("Import campaign archive");
  const review = page.getByRole("dialog", { name: "Review archive import" });
  const apply = review.getByRole("button", { name: "Import", exact: true });
  const title = "Mountain wind " + randomUUID().slice(0, 7);
  const checks: Array<{ mode: string; key?: string; fingerprint?: string }> = [];
  // A full archive can take longer to transmit than the recovery UI takes
  // to appear. Start the UI assertions after the matching network outcome.
  const isImport = (request: Request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/import/campaign";
  const submit = async (action: () => Promise<void>, outcome: "ok" | "lost" | "stale" = "ok") => {
    if (outcome === "lost") {
      const [failed] = await Promise.all([page.waitForEvent("requestfailed", isImport), action()]);
      expect(failed.failure()).toBeTruthy();
      return;
    }
    const [response] = await Promise.all([page.waitForResponse(reply => isImport(reply.request())), action()]);
    if (outcome === "stale") expect(response.status()).toBe(409);
    else expect(response.ok()).toBe(true);
  };
  let created = "";
  let loseReply = true;
  await page.route("**/api/v1/import/campaign", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const { mode, expectedReviewFingerprint } = request.postDataJSON();
    checks.push({ mode, key: request.headers()["idempotency-key"], fingerprint: expectedReviewFingerprint });
    if (mode === "dry_run" || !loseReply) return route.continue();
    loseReply = false;
    const result = await route.fetch();
    if (!result.ok()) return route.fulfill({ response: result });
    created = (await result.json()).importedCampaignIds[0];
    return route.abort("connectionfailed");
  });
  try {
    await submit(() => input.setInputFiles(archiveInput(source)));
    await expect(review).toContainText("Will update");
    await expect(review).toContainText("camp_demo");
    await expect(review).toContainText("Anything already here is replaced");
    await capture(page, info, "update");
    await submit(() => review.getByRole("button", { name: "Make a separate copy" }).click());
    await expect(review).toContainText("New independent campaign");
    await review.getByLabel("New campaign name").fill(title);
    await expect(apply).toHaveCount(0);
    await submit(() => review.getByRole("button", { name: "Review new name" }).click());
    await expect(review).toContainText(title);
    await expect(apply).toBeEnabled();
    expect(checks.map((item) => item.mode)).toEqual(["dry_run", "dry_run", "dry_run"]);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(apply).toBeInViewport();
    expect(await review.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await capture(page, info, "phone");
    await submit(() => apply.click(), "lost");
    const recovery = page.getByLabel("Archive import recovery");
    await expect(recovery).toContainText("Retry checks the same confirmed import");
    expect(created).toBeTruthy();
    expect(created).not.toBe("camp_demo");
    const retry = () => recovery.getByRole("button", { name: "Retry import" }).click();
    await submit(retry);
    await page.setViewportSize({ width: 1366, height: 850 });
    await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText(title);
    expect(checks.slice(-2).map((item) => item.mode)).toEqual(["reject_conflicts", "reject_conflicts"]);
    expect(checks.at(-1)).toEqual(checks.at(-2));
    expect(checks.at(-1)?.key).toBeTruthy();
    expect(checks.at(-1)?.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    const campaigns = await (await page.request.get(tableApi + "/campaigns")).json() as Array<{ id: string; name: string }>;
    expect(campaigns.filter((row) => row.name === title).map((row) => row.id)).toEqual([created]);
    const copy = tableApi + "/campaigns/" + created;
    const independent = await (await page.request.get(copy + "/export")).json();
    expect(independent.data.campaigns[0]).toMatchObject({ id: created, name: title, ownerUserId: "usr_demo_gm" });
    expect(independent.data.members).toMatchObject([{ userId: "usr_demo_gm", role: "owner" }]);
    expect(independent.data.scenes[0].id).not.toBe(source.data.scenes[0].id);
    expect((await (await page.request.get(original)).json()).name).toBe("The Ember Vault");

    await panel.locator(".manage-category-button", { hasText: "Archives" }).click();
    await submit(() => input.setInputFiles(archiveInput(independent)));
    await expect(review).toContainText("Will update");
    const scene = independent.data.scenes[0];
    const sceneUrl = tableApi + "/scenes/" + scene.id;
    const changed = await page.request.patch(sceneUrl, {
      headers: key(), data: { expectedUpdatedAt: scene.updatedAt, name: "A later edit" },
    });
    expect(changed.ok(), await changed.text()).toBe(true);
    await submit(() => apply.click(), "stale");
    await expect(recovery).toContainText("Retry validates this file again");
    await submit(retry);
    await expect(review).toContainText("Will update");
    await review.getByRole("button", { name: "Cancel" }).click();
    expect(checks.slice(-3).map((item) => item.mode)).toEqual(["dry_run", "upsert", "dry_run"]);
    expect((await (await page.request.get(sceneUrl)).json()).name).toBe("A later edit");
  } finally {
    if (created && created !== "camp_demo") {
      const path = tableApi + "/campaigns/" + created;
      const current = await (await page.request.get(path)).json();
      const removed = await page.request.delete(path, { headers: key(), params: { expectedUpdatedAt: current.updatedAt } });
      expect(removed.ok(), await removed.text()).toBe(true);
    }
  }
});
