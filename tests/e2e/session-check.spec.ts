import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import type { MapAsset, Scene, Token } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi, tableSeat } from "./table-seats.js";

const gm = { "x-user-id": "usr_demo_gm" };
const headers = () => ({ ...gm, "idempotency-key": randomUUID() });
const campaign = tableApi + "/campaigns/camp_demo";

test("a GM checks an inactive session map through a real seat and resolves movement and sight", async ({ page, request, browser, baseURL }, info) => {
  test.setTimeout(150_000);
  const capture = async (seat: Page, name: string) => {
    if (process.env.OTTE_E2E_EVIDENCE === "true") await seat.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
  };
  const sceneUrl = (id: string) => tableApi + "/scenes/" + id;
  async function current(id: string): Promise<Scene> {
    const response = await request.get(sceneUrl(id), { headers: gm });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  }
  const title = "The observatory " + randomUUID().slice(0, 6);
  const upload = await request.post(campaign + "/assets/upload", {
    headers: { ...headers(), "content-type": "image/webp", "x-asset-name": "observatory.webp" },
    data: readFileSync("apps/api/demo-art/ember-vault.webp"),
  });
  expect(upload.ok(), await upload.text()).toBe(true);
  const { asset, deduplicated } = await upload.json() as { asset: MapAsset; deduplicated?: boolean };
  const root = await request.get(campaign, { headers: gm });
  const created = await request.post(campaign + "/scenes", {
    headers: headers(),
    data: { name: title, active: false, width: 800, height: 600, gridType: "square", gridSize: 50,
      visibilityMode: "dynamic", backgroundAssetId: asset.id, expectedUpdatedAt: (await root.json()).updatedAt },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const scene: Scene = await created.json();
  const second = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  const player = await second.newPage();
  let session: { id: string; updatedAt: string } | undefined;

  async function place(data: Partial<Token>): Promise<Token> {
    const response = await request.post(sceneUrl(scene.id) + "/tokens", {
      headers: headers(), data: { ...data, expectedUpdatedAt: (await current(scene.id)).updatedAt },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  }

  try {
    const hero = await place({ name: "Wayfarer", x: 370, y: 350, disposition: "friendly", ownerUserIds: ["usr_demo_player"],
      locked: true, visionEnabled: false });
    const secret = await place({ name: "Hidden automaton", x: 410, y: 320, hidden: true, layer: "gm" });
    const plan = await request.post(campaign + "/sessions", { headers: headers(), data: { title, sceneIds: [scene.id] } });
    expect(plan.ok(), await plan.text()).toBe(true);
    session = await plan.json();
    const before = await current(scene.id);
    await page.setViewportSize({ width: 1366, height: 900 });
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await selectInspectorPanel(page, "Sessions");
    const desk = page.getByRole("region", { name: "Session Desk" });
    await desk.getByRole("listitem").filter({ hasText: title }).getByRole("button").first().click();

    const writes: string[] = [];
    page.on("request", (request) => {
      if (["PATCH", "POST", "DELETE"].includes(request.method()) && /\/(?:scenes|campaign-sessions|tokens)\//.test(request.url())) writes.push(request.url());
    });
    await desk.getByRole("button", { name: "Check table", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Table check" });
    const row = dialog.getByRole("button", { name: /Demo Player/ });
    const board = dialog.getByRole("group", { name: title + " read-only player map" });
    await expect(dialog.getByRole("combobox", { name: "Map to check" })).toHaveValue(scene.id);
    await row.click();
    await expect(board).toBeVisible();
    await expect(dialog).toContainText("Movement locked");
    await expect(dialog).toContainText("No sight source");
    await expect(row).toContainText("2 to review");
    await expect(row).toContainText(/Online|On map/);
    await expect(board.locator('[data-token-id="' + secret.id + '"]')).toHaveCount(0);
    await expect(dialog).not.toContainText(secret.name);
    await capture(page, "table-check-before");
    expect(await current(scene.id)).toEqual(before);
    const playerView = await player.request.get(campaign + "/snapshot");
    expect(playerView.ok()).toBe(true);
    expect(await playerView.text()).not.toContain(scene.id);
    expect(writes).toEqual([]);

    const fixed = await request.patch(tableApi + "/tokens/" + hero.id, { headers: headers(), data: {
      locked: false, visionEnabled: true, visionRadius: 350, senses: [{ type: "darkvision", range: 350 }],
      expectedUpdatedAt: hero.updatedAt,
    } });
    expect(fixed.ok(), await fixed.text()).toBe(true);
    await dialog.getByRole("button", { name: "Run again" }).click();
    await expect(row).toContainText("Checked", { timeout: 15_000 });
    await row.click();
    await expect(board).toBeVisible();
    await expect(dialog).not.toContainText("Movement locked");
    await expect(dialog).not.toContainText("No sight source");
    const check = page.waitForResponse((result) => result.request().method() === "HEAD" && result.url().endsWith(asset.url));
    await dialog.getByRole("button", { name: "Test files" }).click();
    expect((await check).ok()).toBe(true);
    await expect(dialog).toContainText("Tested 1 of 1");
    await expect(dialog).not.toContainText("couldn’t deliver");
    await capture(page, "table-check-after");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => dialog.locator(".scene-viewport").evaluate((element) =>
      element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1)).toBe(true);
    await capture(page, "table-check-phone");
    expect(await dialog.evaluate((node) => [node, ...node.querySelectorAll(".session-check-scroll,.session-check-seat")]
      .every((element) => element.scrollWidth <= element.clientWidth + 1))).toBe(true);
    await page.setViewportSize({ width: 1366, height: 900 });
    await dialog.getByRole("button", { name: "Open map", exact: true }).click();
    await expect(page.getByRole("group", { name: title + " interactive battle map" })).toBeVisible();
    expect((await current(scene.id)).active).toBe(false);
    await expect(player.getByText(title, { exact: true })).toHaveCount(0);
    expect(writes).toEqual([]);
  } finally {
    await second.close();
    if (session) {
      await request.delete(tableApi + "/campaign-sessions/" + session.id, { headers: headers(), params: { expectedUpdatedAt: session.updatedAt } });
    }
    const deleted = await request.delete(sceneUrl(scene.id), { headers: headers(), params: { expectedUpdatedAt: (await current(scene.id)).updatedAt } });
    expect(deleted.ok(), await deleted.text()).toBe(true);
    if (!deduplicated) {
      const removed = await request.patch(tableApi + "/assets/" + asset.id + "/lifecycle", {
        headers: headers(), data: { status: "deleted", expectedUpdatedAt: asset.updatedAt },
      });
      expect(removed.ok(), await removed.text()).toBe(true);
    }
  }
});
